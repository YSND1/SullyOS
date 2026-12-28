export interface StoryTheaterImageSelection {
    file: File;
    original: boolean;
}

export interface StoryTheaterImageDescriptor {
    name: string;
    size: number;
    lastModified: number;
    original: boolean;
}

type StoryTheaterImageSave = (
    role: 'user',
    content: string,
    metadata: Record<string, unknown>,
    type: 'text' | 'image',
    deliveryId: string,
) => Promise<number>;

type StoryTheaterImageMetadataUpdate = (
    messageId: number,
    update: (previous: Record<string, unknown>) => Record<string, unknown>,
) => Promise<void>;

export interface PersistStoryTheaterImageTurnOptions {
    text: string;
    selectedImages: StoryTheaterImageSelection[];
    baseMetadata?: Record<string, unknown>;
    retryImageTurn: boolean;
    pendingImageTurnId?: string;
    createTurnId: () => string;
    processImage: (file: File) => Promise<Blob>;
    putBlob: (blob: Blob) => Promise<{ token: string }>;
    saveMessage: StoryTheaterImageSave;
    updateMessageMetadata: StoryTheaterImageMetadataUpdate;
}

export interface PersistedStoryTheaterImageTurn {
    imageTurnId: string;
    userMessageId: number;
    userMessageIds: number[];
    imageRefs: string[];
    descriptors: StoryTheaterImageDescriptor[];
}

/**
 * Persist a text + image turn using stable delivery keys. A failed attempt leaves
 * theaterImageIncomplete=true; retrying with the same imageTurnId safely replays
 * already-written rows and completes only the missing writes.
 */
export async function persistStoryTheaterImageTurn(
    options: PersistStoryTheaterImageTurnOptions,
): Promise<PersistedStoryTheaterImageTurn> {
    const {
        text, selectedImages, baseMetadata = {}, retryImageTurn, pendingImageTurnId,
        createTurnId, processImage, putBlob, saveMessage, updateMessageMetadata,
    } = options;
    if (selectedImages.length === 0) throw new Error('图片剧情轮次至少需要一张图片');
    const imageTurnId = retryImageTurn ? String(pendingImageTurnId || '').trim() : createTurnId();
    if (!imageTurnId) throw new Error('图片重试缺少原始轮次标识，已停止重复写入');

    const descriptors = selectedImages.map(({ file, original }) => ({
        name: file.name,
        size: file.size,
        lastModified: file.lastModified,
        original,
    }));
    const imageRefs: string[] = [];
    for (const selected of selectedImages) {
        const blob = selected.original ? selected.file : await processImage(selected.file);
        const { token } = await putBlob(blob);
        imageRefs.push(token);
    }

    const userMessageId = await saveMessage('user', text, {
        ...baseMetadata,
        theaterImageTurnId: imageTurnId,
        theaterImageCount: imageRefs.length,
        theaterImageFiles: descriptors,
        theaterImageIncomplete: true,
    }, 'text', `${imageTurnId}:text`);
    const userMessageIds = [userMessageId];

    for (const [index, token] of imageRefs.entries()) {
        const imageMessageId = await saveMessage('user', token, {
            theaterImageAttachment: true,
            theaterImageTurnId: imageTurnId,
            theaterImageIndex: index + 1,
            theaterImageCount: imageRefs.length,
        }, 'image', `${imageTurnId}:image:${index + 1}`);
        userMessageIds.push(imageMessageId);
    }

    await updateMessageMetadata(userMessageId, previous => ({
        ...previous,
        theaterImageIncomplete: false,
    }));

    return { imageTurnId, userMessageId, userMessageIds, imageRefs, descriptors };
}
