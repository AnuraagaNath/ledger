"""Layer 3: ServerScannerAdapter implementing ScannerPort + V8 zip-bomb-safe XLSX extractor.

Security guarantees:
- V8: Enforces compressed upload cap, max ZIP entry count, per-entry uncompressed cap,
  total uncompressed cap, streamed chunk reading (never trusts declared headers alone),
  and rejects path-traversal entry names (`..` or leading `/` / `\\`).
- Magic-byte checks reject non-PDF / non-image payloads before invoking native parsers.
- All parsing runs strictly in memory (`io.BytesIO`) with zero temp files left on disk.
"""

from __future__ import annotations

import io
import zipfile
from typing import Protocol

from ledger_services.domain.types import AppError, Result, err, ok

MAX_UPLOAD_BYTES = 10 * 1024 * 1024
MAX_ZIP_ENTRIES = 100
MAX_ENTRY_UNCOMPRESSED_BYTES = 10 * 1024 * 1024
MAX_TOTAL_UNCOMPRESSED_BYTES = 20 * 1024 * 1024
MAX_PDF_PAGES = 3
_READ_CHUNK_BYTES = 64 * 1024


def _is_safe_zip_path(name: str) -> bool:
    if name.startswith(("/", "\\")) or "\x00" in name:
        return False
    normalized = name.replace("\\", "/")
    parts = [part for part in normalized.split("/") if part]
    return ".." not in parts


class _Readable(Protocol):
    def read(self, size: int = -1) -> bytes: ...


def _read_stream_bounded(stream: _Readable, limit: int) -> bytes | None:
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk: bytes = stream.read(_READ_CHUNK_BYTES)
        if not chunk:
            break
        total += len(chunk)
        if total > limit:
            return None
        chunks.append(chunk)
    return b"".join(chunks)


def safe_extract_xlsx_xml(raw_bytes: bytes) -> Result[dict[str, bytes]]:
    """Safely extract `.xml` entries from an `.xlsx` ZIP archive under strict V8 limits."""
    if len(raw_bytes) > MAX_UPLOAD_BYTES:
        return err(
            AppError(
                code="VALIDATION_ERROR",
                message="Uploaded spreadsheet exceeds the 10 MB safety limit.",
            )
        )

    try:
        with zipfile.ZipFile(io.BytesIO(raw_bytes), mode="r") as archive:
            infos = archive.infolist()
            if len(infos) > MAX_ZIP_ENTRIES:
                return err(
                    AppError(
                        code="VALIDATION_ERROR",
                        message="Spreadsheet archive contains too many entries.",
                    )
                )

            extracted: dict[str, bytes] = {}
            total_uncompressed = 0

            for info in infos:
                if not _is_safe_zip_path(info.filename):
                    return err(
                        AppError(
                            code="VALIDATION_ERROR",
                            message="Spreadsheet archive contains an unsafe entry path.",
                        )
                    )
                if info.is_dir() or not info.filename.lower().endswith(".xml"):
                    continue
                if info.file_size > MAX_ENTRY_UNCOMPRESSED_BYTES:
                    return err(
                        AppError(
                            code="VALIDATION_ERROR",
                            message="Spreadsheet XML entry exceeds the 10 MB uncompressed limit.",
                        )
                    )

                remaining_budget = min(
                    MAX_ENTRY_UNCOMPRESSED_BYTES,
                    MAX_TOTAL_UNCOMPRESSED_BYTES - total_uncompressed,
                )
                if remaining_budget < 0:
                    return err(
                        AppError(
                            code="VALIDATION_ERROR",
                            message="Spreadsheet exceeds the 20 MB total uncompressed limit.",
                        )
                    )

                with archive.open(info, mode="r") as entry_stream:
                    content = _read_stream_bounded(entry_stream, remaining_budget)
                if content is None:
                    return err(
                        AppError(
                            code="VALIDATION_ERROR",
                            message="Spreadsheet exceeded safe decompression limits.",
                        )
                    )

                total_uncompressed += len(content)
                extracted[info.filename] = content

            return ok(extracted)
    except (zipfile.BadZipFile, OSError) as exc:
        return err(
            AppError(
                code="PARSE_ERROR",
                message="Uploaded file is not a valid .xlsx archive.",
                cause=exc,
            )
        )


def _looks_like_pdf(raw_bytes: bytes) -> bool:
    return raw_bytes.startswith(b"%PDF-")


def _looks_like_image(raw_bytes: bytes) -> bool:
    return (
        raw_bytes.startswith(b"\xff\xd8\xff")  # JPEG
        or raw_bytes.startswith(b"\x89PNG\r\n\x1a\n")  # PNG
        or (raw_bytes.startswith(b"RIFF") and raw_bytes[8:12] == b"WEBP")  # WebP
    )


class ServerScannerAdapter:
    """Implements `ScannerPort` on the server without browser WASM hangs."""

    def extract_pdf_text(self, file_bytes: bytes) -> Result[str]:
        if len(file_bytes) > MAX_UPLOAD_BYTES:
            return err(
                AppError(code="VALIDATION_ERROR", message="PDF exceeds the 10 MB upload limit.")
            )
        if not _looks_like_pdf(file_bytes):
            return err(AppError(code="PARSE_ERROR", message="Uploaded file is not a valid PDF."))
        try:
            from pypdf import PdfReader
        except ImportError as exc:
            return err(
                AppError(
                    code="PARSE_ERROR",
                    message="PDF reader dependency (pypdf) is not installed on the server.",
                    cause=exc,
                )
            )
        try:
            reader = PdfReader(io.BytesIO(file_bytes))
            pages = reader.pages[:MAX_PDF_PAGES]
            text = "\n".join((page.extract_text() or "") for page in pages)
            return ok(text)
        except Exception as exc:  # noqa: BLE001
            return err(AppError(code="PARSE_ERROR", message="Unable to read PDF bill.", cause=exc))

    def extract_image_text(self, image_bytes: bytes) -> Result[str]:
        if len(image_bytes) > MAX_UPLOAD_BYTES:
            return err(
                AppError(code="VALIDATION_ERROR", message="Image exceeds the 10 MB upload limit.")
            )
        if not _looks_like_image(image_bytes):
            return err(
                AppError(code="PARSE_ERROR", message="Uploaded file is not a supported image.")
            )
        try:
            import pytesseract  # type: ignore[import-untyped]
            from PIL import Image, ImageOps
        except ImportError as exc:
            return err(
                AppError(
                    code="PARSE_ERROR",
                    message=(
                        "OCR dependencies (Pillow, pytesseract) are not installed on the server."
                    ),
                    cause=exc,
                )
            )
        try:
            with Image.open(io.BytesIO(image_bytes)) as img:
                normalized = ImageOps.exif_transpose(img).convert("L")
                normalized.thumbnail((1800, 1800))
                text: str = pytesseract.image_to_string(normalized, timeout=30)
            return ok(text)
        except Exception as exc:  # noqa: BLE001
            return err(
                AppError(code="PARSE_ERROR", message="Unable to read text from image.", cause=exc)
            )
