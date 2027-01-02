import { describe, expect, it, vi } from 'vitest';
import { persistStoryTheaterImageTurn, type StoryTheaterImageSelection } from './storyTheaterImagePersistence';

function image(name: string): StoryTheaterImageSelection {
    const file = {
        name,
        size: name.length * 10,
        lastModified: 123,
    } as unknown as File;
    return { file, original: true };
}

function makeHarness() {
    const rows = new Map<number, { content: string; metadata: Record<string, unknown>; type: 'text' | 'image' }>();
    const byDelivery = new Map<string, number>();
    let nextId = 1;
    let failDeliveryId: string | null = null;
    let failMetadataUpdate = false;

    const saveMessage = vi.fn(async (
        _role: 'user',
        content: string,
        metadata: Record<string, unknown>,
        type: 'text' | 'image',
        deliveryId: string,
    ) => {
        if (deliveryId === failDeliveryId) {
            failDeliveryId = null;
            throw new Error('injected IndexedDB write failure');
        }
        const existing = byDelivery.get(deliveryId);
        if (existing) return existing;
        const id = nextId++;
        rows.set(id, { content, metadata: { ...metadata }, type });
        byDelivery.set(deliveryId, id);
        return id;
    });

    const updateMessageMetadata = vi.fn(async (
        id: number,
        update: (previous: Record<string, unknown>) => Record<string, unknown>,
    ) => {
        if (failMetadataUpdate) {
            failMetadataUpdate = false;
            throw new Error('injected completion-marker failure');
        }
        const row = rows.get(id);
        if (!row) throw new Error('missing text row');
        row.metadata = update(row.metadata);
    });

    const options = (retryImageTurn: boolean, pendingImageTurnId?: string) => ({
        text: '请结合图片继续剧情',
        selectedImages: [image('one.png'), image('two.png')],
        baseMetadata: { theaterContinue: true },
        retryImageTurn,
        pendingImageTurnId,
        createTurnId: () => 'turn-1',
        processImage: vi.fn(async (file: File) => file as Blob),
        putBlob: vi.fn(async (blob: Blob) => ({ token: (blob as File).name.replace('.png', '-blob') })),
        saveMessage,
        updateMessageMetadata,
    });

    return {
        rows,
        saveMessage,
        updateMessageMetadata,
        options,
        failImageWrite: (deliveryId: string) => { failDeliveryId = deliveryId; },
        failMarkerUpdate: () => { failMetadataUpdate = true; },
    };
}

describe('Story Theater 图片轮次幂等保存', () => {
    it('图片楼层中途失败后，用同一轮次重试，不重复写入已成功的文本和图片', async () => {
        const harness = makeHarness();
        harness.failImageWrite('turn-1:image:2');

        await expect(persistStoryTheaterImageTurn(harness.options(false))).rejects.toThrow('injected IndexedDB write failure');
        expect(harness.rows.size).toBe(2);
        const textRow = [...harness.rows.values()].find(row => row.type === 'text');
        expect(textRow?.metadata.theaterImageIncomplete).toBe(true);

        const result = await persistStoryTheaterImageTurn(harness.options(true, 'turn-1'));
        expect(result.imageTurnId).toBe('turn-1');
        expect(result.userMessageIds).toEqual([1, 2, 3]);
        expect(result.imageRefs).toEqual(['one-blob', 'two-blob']);
        expect(harness.rows.size).toBe(3);
        expect(textRow?.metadata.theaterImageIncomplete).toBe(false);
        expect(textRow?.metadata.theaterContinue).toBe(true);
    });

    it('图片均已保存但完成标记写入失败时，重试仍复用同一组 deliveryId', async () => {
        const harness = makeHarness();
        harness.failMarkerUpdate();

        await expect(persistStoryTheaterImageTurn(harness.options(false))).rejects.toThrow('injected completion-marker failure');
        expect(harness.rows.size).toBe(3);
        const result = await persistStoryTheaterImageTurn(harness.options(true, 'turn-1'));

        expect(result.userMessageIds).toEqual([1, 2, 3]);
        expect(harness.rows.size).toBe(3);
        const textRow = [...harness.rows.values()].find(row => row.type === 'text');
        expect(textRow?.metadata.theaterImageIncomplete).toBe(false);
    });

    it('图片预处理或 blob 入库失败时，不写入任何剧情消息', async () => {
        const harness = makeHarness();
        const options = harness.options(false);
        options.putBlob = vi.fn(async () => { throw new Error('blob store unavailable'); });

        await expect(persistStoryTheaterImageTurn(options)).rejects.toThrow('blob store unavailable');
        expect(harness.saveMessage).not.toHaveBeenCalled();
        expect(harness.rows.size).toBe(0);
    });
});
