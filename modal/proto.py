"""Serialize the review document into the message their page decodes.

Their live review path takes the document as protobuf bytes over its socket,
while the saved path takes it as JSON. We ship both from one in-memory dict.

The descriptors are the compiled ones from their own bundle (``descriptors.bin``),
so field numbers and enum values are theirs, not approximations.
"""

import pathlib

from google.protobuf import descriptor_pb2, descriptor_pool, json_format, message_factory

_BUNDLE = pathlib.Path(__file__).parent / "descriptors.bin"
_pool: descriptor_pool.DescriptorPool | None = None


def _response_class():
    global _pool
    if _pool is None:
        bundle = descriptor_pb2.FileDescriptorSet()
        bundle.ParseFromString(_BUNDLE.read_bytes())
        _pool = descriptor_pool.DescriptorPool()
        for descriptor in bundle.file:
            _pool.Add(descriptor)
    return message_factory.GetMessageClass(
        _pool.FindMessageTypeByName("chesscom.ceac.v2.GameReviewResponse")
    )


def to_bytes(document: dict) -> bytes:
    message = json_format.ParseDict(document, _response_class()())
    return message.SerializeToString()
