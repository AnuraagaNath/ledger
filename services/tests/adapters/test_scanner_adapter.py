"""Phase 5 ServerScannerAdapter & V8 Zip-Bomb Protection tests (TDD Red -> Verify -> Green)."""

from __future__ import annotations

import io
import unittest
import zipfile

from ledger_services.adapters.ocr.scanner_adapter import (
    MAX_ENTRY_UNCOMPRESSED_BYTES,
    MAX_UPLOAD_BYTES,
    MAX_ZIP_ENTRIES,
    ServerScannerAdapter,
    safe_extract_xlsx_xml,
)


def _build_zip(entries: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for name, data in entries.items():
            zf.writestr(name, data)
    return buf.getvalue()


class TestSafeXlsxAndScanner(unittest.TestCase):
    def test_extracts_valid_xlsx_xml_entries(self) -> None:
        raw = _build_zip(
            {
                "xl/workbook.xml": b"<workbook/>",
                "xl/worksheets/sheet1.xml": b"<worksheet/>",
                "docProps/app.xml": b"<Properties/>",
            }
        )
        res = safe_extract_xlsx_xml(raw)
        self.assertTrue(res.ok)
        assert res.ok
        self.assertIn("xl/workbook.xml", res.value)
        self.assertIn("xl/worksheets/sheet1.xml", res.value)

    def test_v8_rejects_zip_exceeding_max_entries(self) -> None:
        entries = {f"xl/sheet{i}.xml": b"<x/>" for i in range(MAX_ZIP_ENTRIES + 1)}
        raw = _build_zip(entries)
        res = safe_extract_xlsx_xml(raw)
        self.assertFalse(res.ok)
        assert not res.ok
        self.assertEqual(res.error.code, "VALIDATION_ERROR")

    def test_v8_rejects_zip_bomb_exceeding_single_entry_limit(self) -> None:
        huge = b"0" * (MAX_ENTRY_UNCOMPRESSED_BYTES + 1024)
        raw = _build_zip({"xl/worksheets/sheet1.xml": huge})
        res = safe_extract_xlsx_xml(raw)
        self.assertFalse(res.ok)
        assert not res.ok
        self.assertEqual(res.error.code, "VALIDATION_ERROR")

    def test_v8_rejects_zip_path_traversal_entry(self) -> None:
        raw = _build_zip({"../../evil.xml": b"<bad/>"})
        res = safe_extract_xlsx_xml(raw)
        self.assertFalse(res.ok)
        assert not res.ok
        self.assertEqual(res.error.code, "VALIDATION_ERROR")

    def test_v8_rejects_oversized_upload(self) -> None:
        oversized = b"x" * (MAX_UPLOAD_BYTES + 1)
        res = safe_extract_xlsx_xml(oversized)
        self.assertFalse(res.ok)
        assert not res.ok
        self.assertEqual(res.error.code, "VALIDATION_ERROR")

    def test_rejects_invalid_pdf_and_image_magic_bytes(self) -> None:
        scanner = ServerScannerAdapter()
        pdf_res = scanner.extract_pdf_text(b"not a pdf file")
        self.assertFalse(pdf_res.ok)
        assert not pdf_res.ok
        self.assertEqual(pdf_res.error.code, "PARSE_ERROR")

        img_res = scanner.extract_image_text(b"not an image")
        self.assertFalse(img_res.ok)
        assert not img_res.ok
        self.assertEqual(img_res.error.code, "PARSE_ERROR")


if __name__ == "__main__":
    unittest.main()
