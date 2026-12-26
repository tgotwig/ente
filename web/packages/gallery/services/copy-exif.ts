import ExifReader from "exifreader";

const exifIFDTag = 0x8769;
const thumbnailOffsetTag = 0x0201;
const thumbnailLengthTag = 0x0202;

const shortType = 3;

const jpegStartLength = 2;
const maxJPEGSegmentLength = 0xffff;

// Return the edited version of a photo with the Exif data of the photo, such as
// the camera, the exposure and the place. Only a JPEG can take it, which is what
// edited photos are. Edited screenshots, for example, are PNGs.
//
// The data is copied as a whole, since camera makers refer to fixed positions
// in it. Only the parts that no longer fit the picture are changed.
export const copyExif = async (photo: Blob, edited: File): Promise<File> => {
    const editedExif = locateExif(await edited.arrayBuffer());
    const { FileType, ...size } = editedExif.tags ?? {};
    const width = size["Image Width"]?.value;
    const height = size["Image Height"]?.value;
    if (FileType?.value != "jpeg" || !width || !height) return edited;

    const photoData = await photo.arrayBuffer();
    const { block } = locateExif(photoData);
    if (!block) return edited;

    const exif = exifData(photoData, block);
    adaptToPicture(exif, width, height);

    const header = new TextEncoder().encode("Exif\0\0");
    const segmentLength = 2 + header.length + exif.byteLength;
    if (segmentLength > maxJPEGSegmentLength) {
        throw new Error(`Too much Exif data for a JPEG (${segmentLength})`);
    }
    const segmentStart = new DataView(new ArrayBuffer(4));
    segmentStart.setUint16(0, 0xffe1);
    segmentStart.setUint16(2, segmentLength);

    // Some browsers have added a few Exif tags of their own.
    const { start, end } = editedExif.block ?? {
        start: jpegStartLength,
        end: jpegStartLength,
    };
    return new File(
        [
            edited.slice(0, jpegStartLength),
            segmentStart,
            header,
            exif,
            edited.slice(jpegStartLength, start),
            edited.slice(end),
        ],
        edited.name,
    );
};

const locateExif = (data: ArrayBuffer) => {
    const { file, metadataRange } = ExifReader.load(data, {
        expanded: true,
        includeOffsets: true,
        includeTags: { exif: true, file: true },
    });
    return {
        tags: file,
        block: metadataRange?.blocks.find(({ type }) => type == "exif"),
    };
};

// The data in the block, without the header that depends on the file format.
const exifData = (
    data: ArrayBuffer,
    { start, end }: { start: number; end: number },
) => {
    const view = new DataView(data, start, end - start);
    let offset = 0;
    // Both byte orders have a mark of their own.
    while (![0x49492a00, 0x4d4d002a].includes(view.getUint32(offset))) offset++;
    return data.slice(start + offset, end);
};

const adaptToPicture = (exif: ArrayBuffer, width: number, height: number) => {
    const view = new DataView(exif);
    const isLittleEndian = view.getUint8(0) == 0x49;
    const readShort = (offset: number) =>
        view.getUint16(offset, isLittleEndian);
    const readLong = (offset: number) => view.getUint32(offset, isLittleEndian);

    const entriesAt = (offset: number) =>
        Array.from({ length: readShort(offset) }, (_, i) => {
            const entryOffset = offset + 2 + i * 12;
            return {
                tag: readShort(entryOffset),
                type: readShort(entryOffset + 2),
                valueOffset: entryOffset + 8,
            };
        });
    const readValue = (entries: ReturnType<typeof entriesAt>, tag: number) => {
        const entry = entries.find((entry) => entry.tag == tag);
        return entry ? readLong(entry.valueOffset) : 0;
    };

    const mainOffset = readLong(4);
    const mainEntries = entriesAt(mainOffset);
    const exifOffset = readValue(mainEntries, exifIFDTag);

    const newValues = new Map([
        [0x0100, width],
        [0x0101, height],
        [0x0112, 1], // The orientation. Edited pictures are already upright.
        [0xa001, 1], // The color space, which is sRGB.
        [0xa002, width],
        [0xa003, height],
    ]);
    for (const { tag, type, valueOffset } of [
        ...mainEntries,
        ...(exifOffset ? entriesAt(exifOffset) : []),
    ]) {
        const value = newValues.get(tag);
        if (value === undefined) continue;
        if (type == shortType) {
            view.setUint16(valueOffset, value, isLittleEndian);
        } else {
            view.setUint32(valueOffset, value, isLittleEndian);
        }
    }

    // The embedded thumbnail still shows what was cropped away, so overwrite it.
    const nextOffset = mainOffset + 2 + mainEntries.length * 12;
    const thumbnailOffset = readLong(nextOffset);
    if (thumbnailOffset) {
        const entries = entriesAt(thumbnailOffset);
        const start = readValue(entries, thumbnailOffsetTag);
        const length = readValue(entries, thumbnailLengthTag);
        if (start) new Uint8Array(exif).fill(0, start, start + length);
        view.setUint32(nextOffset, 0, isLittleEndian);
    }
};
