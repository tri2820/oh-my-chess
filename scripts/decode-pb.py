"""Decode a protobuf message without its schema.

Reads the wire format directly: tags, varints, 64/32 bit values, and length
delimited chunks, printing nested messages by indentation. Strings that look
like text are shown as text, everything else as numbers or hex.

    python3 scripts/decode-pb.py /tmp/review-frame.bin
"""

import sys


class Truncated(Exception):
    pass


def read_varint(buf, index):
    shift = 0
    value = 0
    while True:
        if index >= len(buf):
            raise Truncated
        byte = buf[index]
        index += 1
        value |= (byte & 0x7F) << shift
        if not byte & 0x80:
            return value, index
        shift += 7


def printable(raw: bytes) -> bool:
    if not raw:
        return False
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        return False
    return all(32 <= ord(c) < 127 or c in "\n\t" for c in text)


def walk(buf, depth, out, indent=""):
    index = 0
    while index < len(buf):
        try:
            tag, index = read_varint(buf, index)
        except Truncated:
            return
        field, wire = tag >> 3, tag & 7

        if wire == 0:
            value, index = read_varint(buf, index)
            out.append(f"{indent}{field}: {value}")
        elif wire == 1:
            chunk = buf[index : index + 8]
            index += 8
            out.append(f"{indent}{field}: fixed64 {chunk.hex()}")
        elif wire == 5:
            chunk = buf[index : index + 4]
            index += 4
            out.append(f"{indent}{field}: fixed32 {chunk.hex()}")
        elif wire == 2:
            size, index = read_varint(buf, index)
            chunk = buf[index : index + size]
            index += size
            if printable(chunk) and len(chunk) < 400:
                out.append(f"{indent}{field}: text {chunk.decode('utf-8')!r}")
            elif depth < 12 and looks_like_message(chunk):
                nested: list[str] = []
                try:
                    walk(chunk, depth + 1, nested, indent + "  ")
                except (Truncated, IndexError):
                    nested = []
                if nested:
                    out.append(f"{indent}{field}: {{ (+{size}b)")
                    out.extend(nested)
                    out.append(f"{indent}}}")
                else:
                    out.append(f"{indent}{field}: bytes ({size}b) {chunk[:16].hex()}")
            else:
                head = chunk[:16].hex()
                out.append(f"{indent}{field}: bytes ({size}b) {head}")
        else:
            return


def looks_like_message(buf: bytes) -> bool:
    """First tag must be plausible: field 1..2000, wire type we handle."""
    if len(buf) < 2:
        return False
    try:
        tag, _ = read_varint(buf, 0)
    except (Truncated, IndexError):
        return False
    field, wire = tag >> 3, tag & 7
    return 0 < field < 2000 and wire in (0, 1, 2, 5)


def main():
    path = sys.argv[1]
    with open(path, "rb") as handle:
        buf = handle.read()
    out: list[str] = []
    walk(buf, 0, out)
    print("\n".join(out[:4000]))
    print(f"# {len(buf)} bytes, {len(out)} lines")


if __name__ == "__main__":
    main()
