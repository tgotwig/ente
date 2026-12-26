import { copyExif } from "ente-gallery/services/copy-exif";
import ExifReader from "exifreader";
import { expect, test } from "vitest";

const text = (value: string) => [...new TextEncoder().encode(value)];

const long = (value: number) => [
    value >>> 24,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
];

const short = (value: number) => long(value).slice(2);

const thumbnail = text("uncropped");

// Exif data with the camera, the orientation, the size and a thumbnail.
const exifData = (isLittleEndian = false) => {
    const inOrder = (bytes: number[]) =>
        isLittleEndian ? bytes.toReversed() : bytes;
    const entry = (tag: number, type: number, count: number, value: number[]) =>
        [
            inOrder(short(tag)),
            inOrder(short(type)),
            inOrder(long(count)),
            value,
        ].flat();
    const shortEntry = (tag: number, value: number) =>
        entry(tag, 3, 1, [...inOrder(short(value)), 0, 0]);
    const longEntry = (tag: number, value: number) =>
        entry(tag, 4, 1, inOrder(long(value)));

    return [
        // 0: the header
        ...text(isLittleEndian ? "II" : "MM"),
        ...inOrder(short(42)),
        ...inOrder(long(8)),
        // 8: the main tags
        ...inOrder(short(3)),
        ...entry(0x010f, 2, 4, text("Cam\0")),
        ...shortEntry(0x0112, 6),
        ...longEntry(0x8769, 50),
        ...inOrder(long(92)),
        // 50: the Exif tags
        ...inOrder(short(3)),
        ...shortEntry(0xa001, 65535),
        ...longEntry(0xa002, 4000),
        ...shortEntry(0xa003, 3000),
        ...inOrder(long(0)),
        // 92: the tags of the thumbnail
        ...inOrder(short(2)),
        ...longEntry(0x0201, 122),
        ...longEntry(0x0202, thumbnail.length),
        ...inOrder(long(0)),
        // 122: the thumbnail
        ...thumbnail,
    ];
};

const jpegSegment = (marker: number, content: number[]) => [
    0xff,
    marker,
    ...short(content.length + 2),
    ...content,
];

const exifSegment = (data: number[]) =>
    jpegSegment(0xe1, [...text("Exif\0\0"), ...data]);

const jpeg = (width: number, height: number, exif: number[] = []) =>
    new File(
        [
            new Uint8Array([
                ...[0xff, 0xd8],
                ...jpegSegment(0xe0, [...text("JFIF\0"), 1, 1, 0, 0, 1, 0, 1]),
                ...exif,
                ...jpegSegment(0xc0, [
                    8,
                    ...short(height),
                    ...short(width),
                    ...[3, 1, 17, 0, 2, 17, 1, 3, 17, 1],
                ]),
                ...jpegSegment(0xda, [3, 1, 0, 2, 17, 3, 17, 0, 63, 0]),
                ...text("picture"),
                ...[0xff, 0xd9],
            ]),
        ],
        "IMG_1.jpeg",
    );

const box = (type: string, ...contents: number[][]) => {
    const content = contents.flat();
    return [...long(content.length + 8), ...text(type), ...content];
};

const heic = (exif: number[]) => {
    const item = [...long(6), ...text("Exif\0\0"), ...exif];
    const start = [
        ...box("ftyp", text("heic"), long(0), text("mif1heic")),
        ...box(
            "meta",
            long(0),
            box(
                "iinf",
                long(0),
                short(1),
                box(
                    "infe",
                    long(0x02000000),
                    short(9),
                    short(0),
                    text("Exif\0"),
                ),
            ),
        ),
    ];
    const ilocLength = 30;
    const itemOffset = start.length + ilocLength + 8;
    const iloc = box(
        "iloc",
        long(0),
        [0x44, 0],
        short(1),
        [...short(9), ...short(0), ...short(1)],
        [...long(itemOffset), ...long(item.length)],
    );
    const metaOffset = 24;
    start.splice(
        metaOffset,
        4,
        ...long(start.length - metaOffset + iloc.length),
    );
    return new Blob([
        new Uint8Array([...start, ...iloc, ...box("mdat", item)]),
    ]);
};

const readTags = async (file: Blob) => {
    const tags = ExifReader.load(await file.arrayBuffer(), {
        expanded: true,
        includeOffsets: true,
    });
    return {
        make: tags.exif?.Make?.description,
        orientation: tags.exif?.Orientation?.value,
        colorSpace: tags.exif?.ColorSpace?.value,
        width: tags.exif?.PixelXDimension?.value,
        height: tags.exif?.PixelYDimension?.value,
        thumbnail: tags.Thumbnail,
        blocks: tags.metadataRange?.blocks.map(({ type }) => type),
    };
};

const adaptedTags = {
    make: "Cam",
    orientation: 1,
    colorSpace: 1,
    width: 30,
    height: 20,
    thumbnail: undefined,
    blocks: ["exif", "jfif", "file"],
};

const textOf = async (file: Blob) =>
    new TextDecoder("latin1").decode(await file.arrayBuffer());

test.each([
    ["JPEG", jpeg(4000, 3000, exifSegment(exifData()))],
    ["little endian JPEG", jpeg(4000, 3000, exifSegment(exifData(true)))],
    ["HEIC", heic(exifData())],
])("an edited %s keeps the camera data", async (_, photo) => {
    expect(await readTags(photo)).toMatchObject({
        orientation: 6,
        width: 4000,
    });

    const edited = await copyExif(photo, jpeg(30, 20));

    expect(edited.name).toBe("IMG_1.jpeg");
    expect(await readTags(edited)).toEqual(adaptedTags);
    expect(await textOf(edited)).toContain("picture");
    expect(await textOf(edited)).not.toContain("uncropped");
});

test("the camera data replaces the tags written by the browser", async () => {
    const browserExif = exifData();
    browserExif.splice(18, 3, ...text("Web"));
    const edited = jpeg(30, 20, exifSegment(browserExif));

    const result = await copyExif(
        jpeg(4000, 3000, exifSegment(exifData())),
        edited,
    );

    expect(await readTags(result)).toEqual(adaptedTags);
    expect(result.size).toBe(edited.size);
});

test("an edited photo without camera data is not changed", async () => {
    const edited = jpeg(30, 20);

    expect(await copyExif(jpeg(4000, 3000), edited)).toBe(edited);
});

test("an edited screenshot stays a PNG", async () => {
    const png = new File(
        [
            new Uint8Array([
                ...[0x89, ...text("PNG\r\n"), 0x1a, 0x0a],
                ...[...long(13), ...text("IHDR"), ...long(30), ...long(20)],
                ...[8, 2, 0, 0, 0, ...long(0)],
                ...[...long(0), ...text("IEND"), ...long(0)],
            ]),
        ],
        "IMG_2.png",
    );

    expect(await copyExif(jpeg(4000, 3000, exifSegment(exifData())), png)).toBe(
        png,
    );
});
