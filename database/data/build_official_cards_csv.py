"""
Gera database/data/official_cards.csv a partir da planilha oficial de cartelas.

Fonte da verdade: BD_SHOW_PREMIOS_-_15.000_CARTELAS.xlsm (aba "BD").
As colunas da planilha vêm como B/I/N/G/O (padrão bingo), mas as letras oficiais
da cartela são AJUDE. Mapeamento: B->A, I->J, N->U, G->D, O->E.

Uso:  python build_official_cards_csv.py <caminho_do_xlsm> <saida.csv>
"""
import csv
import sys

import openpyxl

SHEET = "BD"
LETTER_MAP = {"B": "A", "I": "J", "N": "U", "G": "D", "O": "E"}
SHEET_LETTER_ORDER = ["B", "I", "N", "G", "O"]  # ordem das colunas na planilha
OFFICIAL_ORDER = ["A", "J", "U", "D", "E"]     # ordem oficial AJUDE
POSITIONS = 4

def main(xlsm_path: str, out_path: str) -> None:
    wb = openpyxl.load_workbook(xlsm_path, read_only=True, data_only=True)
    ws = wb[SHEET]
    rows = ws.iter_rows(values_only=True)
    next(rows)  # cabeçalho

    header = ["card_number", "qr_code"] + [
        f"{letter}{pos}" for letter in OFFICIAL_ORDER for pos in range(1, POSITIONS + 1)
    ]

    count = 0
    with open(out_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(header)
        for row in rows:
            if row[0] is None:
                continue
            card_number = str(row[0]).strip().zfill(6)
            qr_code = str(row[1]).strip() if row[1] is not None else ""
            values = []
            by_letter = {}
            for sheet_letter in SHEET_LETTER_ORDER:
                start = 2 + SHEET_LETTER_ORDER.index(sheet_letter) * POSITIONS
                by_letter[LETTER_MAP[sheet_letter]] = row[start : start + POSITIONS]
            for letter in OFFICIAL_ORDER:
                values.extend(by_letter[letter])
            writer.writerow([card_number, qr_code, *values])
            count += 1
    print(f"{count} cartelas escritas em {out_path}")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
