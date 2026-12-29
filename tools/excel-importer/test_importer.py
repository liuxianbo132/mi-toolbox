"""Self-contained verification tests for the lossless openpyxl Excel importer."""

from __future__ import annotations

import base64
import json
import sys
import tempfile
import threading
import urllib.error
import urllib.request
from datetime import date
from pathlib import Path

from openpyxl import Workbook

sys.path.insert(0, str(Path(__file__).resolve().parent))
import importer  # noqa: E402


def build_test_workbook(dest: Path) -> None:
    wb = Workbook()

    # Sheet 1: Chinese header aliases, lossless 13-digit barcodes, empty cells, date formats, bad rows mixed in
    ws1 = wb.active
    ws1.title = "日常库存"
    ws1.append(["品名", "品类", "品牌", "规格", "库存数量", "单位", "生产日期", "有效期至", "位置", "条形码", "备注"])

    # Row 2: Text 13-digit EAN barcode + native Excel date
    ws1.append(["纯牛奶", "食品", "示例牧场", "250ml", 6, "盒", "2026/12/20", date(2027, 6, 18), "冰箱冷藏", "6901234567890", "早餐饮用"])
    ws1["J2"].number_format = "@"

    # Row 3: Same item second batch (tests RPC multi-batch grouping) + exact integer 13-digit barcode + Chinese date
    ws1.append(["纯牛奶", "食品", "示例牧场", "250ml", 4, "盒", "2026年12月25日", "2027.06.23", "厨房储物柜", "6901234567890", "囤货"])
    ws1["J3"].number_format = "@"

    # Row 4: Blank row (should be silently skipped)
    ws1.append([None, None, None, None, None, None, None, None, None, None, None])

    # Row 5: Leading-zero barcode preserved verbatim + nullable expiry (no expiry) + empty cells
    ws1.append(["抽纸", "日用品", "示例洁柔", "120抽", 4, "包", None, None, "客厅储物柜", "0012345678905", None])
    ws1["J5"].number_format = "@"

    # Row 6: Exact integer 13-digit barcode (non-scientific numeric cell) + 8-digit compact date
    ws1.append(["矿泉水", "饮料", "示例山泉", "550ml", 12, "瓶", None, "20271130", "阳台", 6921168509256, ""])

    # Row 7: Scientific notation barcode string (MUST be intercepted & cleared with warning, row still valid!)
    ws1.append(["酸奶", "食品", "示例乳业", "100g", 3, "杯", "2026-12-20", "2027-01-10", "冰箱冷藏", "6.901235e+12", "旧表导坏条码"])

    # Row 8: Float barcode cell (non-integer float stored in XML <v> -> parsed by openpyxl as float!)
    ws1.append(["苏打饼干", "零食", "示例烘焙", "200g", 2, "盒", None, "2027-09-01", "零食架", 6901234567890.5, ""])

    # Row 9: Integer barcode with Excel scientific number_format (MUST be intercepted!)
    ws1.append(["番茄酱", "食品", "示例调味", "300g", 1, "瓶", None, "2027-08-15", "调料架", 6901234567899, ""])
    ws1["J9"].number_format = "0.00E+00"

    # Row 10: Integer barcode truncated by prior Excel scientific save (trailing 000000)
    ws1.append(["玉米片", "食品", "示例谷物", "350g", 1, "袋", None, "2027-10-01", "零食架", 6901235000000, ""])

    # Row 11: ERROR row — missing item name (must NOT abort batch)
    ws1.append(["", "食品", "无名", "100g", 1, "袋", None, "2027-05-01", "冰箱", None, "缺品名"])

    # Row 12: ERROR row — negative quantity & impossible calendar date (must NOT abort batch)
    ws1.append(["过期测试面条", "食品", None, None, -2, "包", None, "2026-02-30", "厨房", None, "错数量错日期"])

    # Row 13: ERROR row — production_date > expiry_date (must NOT abort batch)
    ws1.append(["倒挂日期豆奶", "食品", None, None, 2, "盒", "2027-08-01", "2027-07-01", "冰箱", None, "日期倒挂"])

    # Row 14: Valid row AFTER error rows (proves error rows never stop batch)
    ws1.append(["布洛芬缓释胶囊", "常备药", "示例药业", "0.3g*20粒", 1, "盒", None, "2028-03-31", "客厅药箱", "6912345678901", "退热止痛"])
    ws1["J14"].number_format = "@"

    # Sheet 2: Different header aliases + production_date + shelf_life_days (+N-1 rule)
    ws2 = wb.create_sheet("新入库清单")
    ws2.append(["商品名称", "类别", "数量", "单位", "生产日期", "保质期", "开封后有效期", "补货阈值", "存放位置", "商品条码"])
    ws2.append(["全麦吐司", "食物", 2, "袋", "2026-10-01", "180天", 5, 1, "餐桌面包箱", "6987654321098"])
    ws2["J2"].number_format = "@"
    ws2.append(["猫罐头", "宠物", None, "罐", "2026-12-01", "6个月", None, 2, "阳台零食架", None])

    wb.save(dest)


def http_json(url: str, data: dict | None = None) -> tuple[int, dict]:
    body = None if data is None else json.dumps(data).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        headers={"Content-Type": "application/json"} if body is not None else {},
        method="POST" if body is not None else "GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read().decode("utf-8"))


def run_all() -> None:
    passed = 0

    def expect(cond: bool, label: str) -> None:
        nonlocal passed
        if not cond:
            raise AssertionError(f"FAIL: {label}")
        passed += 1
        print(f"PASS {label}")

    # 0. Confirm pandas & markitdown are never imported
    expect("pandas" not in sys.modules and "markitdown" not in sys.modules, "zero_pandas_zero_markitdown")

    with tempfile.TemporaryDirectory(prefix="mi-xlsx-test-") as td:
        root = Path(td)
        xlsx_path = root / "sample_lossless.xlsx"
        bad_ext = root / "legacy.xls"
        bad_zip = root / "corrupt.xlsx"
        build_test_workbook(xlsx_path)
        bad_ext.write_bytes(b"fake xls")
        bad_zip.write_bytes(b"corrupt zip payload")

        # 1. Default-off gate
        for env_case in [{}, {"MI_XLSX_IMPORT_ENABLED": "0"}]:
            try:
                importer.parse_xlsx_inventory(xlsx_path, env=env_case)
                raise AssertionError("Should block when disabled")
            except importer.ImportErrorBase as exc:
                expect(exc.code == "XLSX_IMPORT_DISABLED" and exc.status == 503, f"default_off_gate({env_case})")

        # 2. Full lossless parse
        res = importer.parse_xlsx_inventory(xlsx_path, env={"MI_XLSX_IMPORT_ENABLED": "1"})
        expect(res["ok"] is True and res["engine"] == "openpyxl-read-only", "parse_ok_openpyxl_read_only")
        expect(res["summary"]["validRows"] == 11, f"valid_rows==11 (got {res['summary']['validRows']})")
        expect(res["summary"]["errorRows"] == 3, f"error_rows==3 (got {res['summary']['errorRows']})")

        by_name = {}
        for r in res["previewRows"]:
            by_name.setdefault(r["name"], []).append(r)

        # 3. 13-digit barcode lossless preservation (text, leading zero, exact int)
        expect(by_name["纯牛奶"][0]["barcode"] == "6901234567890", "barcode_13_digit_text_exact")
        expect(by_name["抽纸"][0]["barcode"] == "0012345678905", "barcode_leading_zero_exact")
        expect(by_name["矿泉水"][0]["barcode"] == "6921168509256", "barcode_13_digit_int_exact")
        expect(by_name["布洛芬缓释胶囊"][0]["barcode"] == "6912345678901", "valid_row_after_errors_preserved")
        expect(by_name["全麦吐司"][0]["barcode"] == "6987654321098", "sheet2_barcode_13_digit_exact")

        # 4. Scientific notation & float barcode interception (must clear + warn)
        expect(by_name["酸奶"][0]["barcode"] is None, "sci_string_barcode_cleared")
        expect(any(w["code"] == "BARCODE_SCIENTIFIC_NOTATION" and w["row"] == 7 for w in res["warnings"]), "sci_string_barcode_warned")
        expect(by_name["苏打饼干"][0]["barcode"] is None, "float_barcode_cleared")
        expect(any(w["code"] == "BARCODE_FLOAT_PRECISION_RISK" and w["row"] == 8 for w in res["warnings"]), "float_barcode_warned")
        expect(by_name["番茄酱"][0]["barcode"] is None, "sci_format_barcode_cleared")
        expect(any(w["code"] == "BARCODE_SCIENTIFIC_FORMAT" and w["row"] == 9 for w in res["warnings"]), "sci_format_barcode_warned")
        expect(by_name["玉米片"][0]["barcode"] is None, "rounded_sci_int_barcode_cleared")
        expect(any(w["code"] == "BARCODE_SUSPECT_ROUNDED_SCIENTIFIC" and w["row"] == 10 for w in res["warnings"]), "rounded_sci_int_barcode_warned")

        # 5. Dates & +N-1 shelf-life calculation & empty cells
        expect(by_name["纯牛奶"][0]["production_date"] == "2026-12-20" and by_name["纯牛奶"][0]["expiry_date"] == "2027-06-18", "date_slash_and_native_date")
        expect(by_name["纯牛奶"][1]["production_date"] == "2026-12-25" and by_name["纯牛奶"][1]["expiry_date"] == "2027-06-23", "date_chinese_and_dot")
        expect(by_name["矿泉水"][0]["expiry_date"] == "2027-11-30", "date_compact_yyyymmdd")
        expect(by_name["抽纸"][0]["expiry_date"] is None and by_name["抽纸"][0]["remark"] is None, "empty_cells_nullable")
        expect(by_name["全麦吐司"][0]["expiry_date"] == "2027-03-29", "shelf_life_days_plus_n_minus_1")
        expect(by_name["猫罐头"][0]["expiry_date"] == "2027-05-29" and by_name["猫罐头"][0]["quantity"] == 1, "shelf_life_months_and_empty_qty_default")

        # 6. Error rows recorded cleanly without aborting batch
        err_codes = {e["code"] for e in res["errors"]}
        expect({"MISSING_NAME", "INVALID_QUANTITY", "INVALID_EXPIRY_DATE", "PRODUCTION_AFTER_EXPIRY"}.issubset(err_codes), f"error_codes_complete ({err_codes})")

        # 7. RPC payload alignment with create_stock_batches_atomic (SQL 20)
        milk_rpc = next(p for p in res["rpcPayloads"] if p["p_item"]["name"] == "纯牛奶")
        expect(
            milk_rpc["rpc"] == "create_stock_batches_atomic"
            and milk_rpc["p_item"]["barcode"] == "6901234567890"
            and len(milk_rpc["p_batches"]) == 2,
            "rpc_multi_batch_grouping_sql20_aligned",
        )

        # 8. Security guardrails
        for fn, expected_code, label in [
            (lambda: importer.parse_xlsx_inventory(bad_ext, env={"MI_XLSX_IMPORT_ENABLED": "1"}), "UNSUPPORTED_EXTENSION", "guardrail_unsupported_ext"),
            (lambda: importer.parse_xlsx_inventory(bad_zip, env={"MI_XLSX_IMPORT_ENABLED": "1"}), "INVALID_ARCHIVE", "guardrail_invalid_archive"),
            (lambda: importer.parse_xlsx_inventory(xlsx_path, env={"MI_XLSX_IMPORT_ENABLED": "1"}, max_file_bytes=128), "FILE_TOO_LARGE", "guardrail_file_too_large"),
            (lambda: importer.parse_xlsx_inventory(xlsx_path, env={"MI_XLSX_IMPORT_ENABLED": "1"}, max_unzipped_bytes=256), "ARCHIVE_TOO_LARGE", "guardrail_zip_bomb"),
        ]:
            try:
                fn()
                raise AssertionError(f"Should fail: {label}")
            except importer.ImportErrorBase as exc:
                expect(exc.code == expected_code, label)

        # 9. Loopback HTTP sidecar: default-off vs enabled
        srv_off = importer.make_http_server("127.0.0.1", 0, env={"MI_XLSX_IMPORT_ENABLED": "0"})
        port_off = srv_off.server_address[1]
        threading.Thread(target=srv_off.serve_forever, daemon=True).start()
        try:
            st, body = http_json(f"http://127.0.0.1:{port_off}/health")
            expect(st == 200 and body["enabled"] is False, "http_health_default_off")
            st2, body2 = http_json(
                f"http://127.0.0.1:{port_off}/preview",
                {"filename": "sample.xlsx", "contentBase64": base64.b64encode(xlsx_path.read_bytes()).decode("ascii")},
            )
            expect(st2 == 503 and body2["code"] == "XLSX_IMPORT_DISABLED", "http_preview_blocked_default_off")
        finally:
            srv_off.shutdown()
            srv_off.server_close()

        srv_on = importer.make_http_server("127.0.0.1", 0, env={"MI_XLSX_IMPORT_ENABLED": "1"})
        port_on = srv_on.server_address[1]
        threading.Thread(target=srv_on.serve_forever, daemon=True).start()
        try:
            st, body = http_json(f"http://127.0.0.1:{port_on}/health")
            expect(st == 200 and body["enabled"] is True, "http_health_enabled")
            st2, body2 = http_json(
                f"http://127.0.0.1:{port_on}/preview",
                {"filename": "sample.xlsx", "contentBase64": base64.b64encode(xlsx_path.read_bytes()).decode("ascii")},
            )
            expect(st2 == 200 and body2["summary"]["validRows"] == 11 and body2["summary"]["errorRows"] == 3, "http_preview_enabled_ok")
        finally:
            srv_on.shutdown()
            srv_on.server_close()

        print(f"\nALL_TESTS_PASSED ({passed}/{passed})")
        print("\n--- SAMPLE SUMMARY ---")
        print(json.dumps(res["summary"], ensure_ascii=False, indent=2))
        print("\n--- SAMPLE RPC PAYLOAD (纯牛奶 2 批次 + 13 位条码原样) ---")
        print(json.dumps(milk_rpc, ensure_ascii=False, indent=2))
        print("\n--- SAMPLE WARNINGS (科学计数法/浮点拦截) ---")
        print(json.dumps(res["warnings"], ensure_ascii=False, indent=2))
        print("\n--- SAMPLE ERRORS (错误行不中断整批) ---")
        print(json.dumps(res["errors"], ensure_ascii=False, indent=2))


if __name__ == "__main__":
    run_all()
