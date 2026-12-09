"""Generate D1 edition rows from official Open Library dumps without copying descriptions."""
import argparse
import gzip
import json
import re
import unicodedata


def normalize(value):
    text = unicodedata.normalize("NFKC", value).lower()
    return "".join(character for character in text if character.isalnum())


def isbn13(value):
    isbn = re.sub(r"[-\s]", "", value or "").upper()
    if re.fullmatch(r"[0-9]{9}[0-9X]", isbn):
        if sum((10 - index) * (10 if digit == "X" else int(digit)) for index, digit in enumerate(isbn)) % 11:
            return ""
        prefix = "978" + isbn[:9]
        return prefix + str(-sum(int(digit) * (3 if index % 2 else 1) for index, digit in enumerate(prefix)) % 10)
    if re.fullmatch(r"97[89][0-9]{10}", isbn) and sum(
        int(digit) * (3 if index % 2 else 1) for index, digit in enumerate(isbn)
    ) % 10 == 0:
        return isbn
    return ""


def records(path, selected=None):
    opener = gzip.open if str(path).endswith(".gz") else open
    with opener(path, "rt", encoding="utf-8") as stream:
        for line in stream:
            columns = line.rstrip("\n").split("\t", 4)
            if len(columns) == 5 and (selected is None or columns[1] in selected):
                yield columns[1], json.loads(columns[4])


def keys(items, entity):
    result = []
    for item in items or []:
        if isinstance(item, dict):
            value = item.get(entity, item)
            if isinstance(value, dict) and isinstance(value.get("key"), str):
                result.append(value["key"])
    return result


def texts(items, limit):
    return list(dict.fromkeys(item.strip()[:240] for item in items or [] if isinstance(item, str) and item.strip()))[:limit]


def literal(value):
    return "'" + value.replace("\x00", "").replace("'", "''") + "'"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("books", help="JSON array containing title and/or isbn")
    parser.add_argument("editions", help="official editions dump TSV or TSV.gz")
    parser.add_argument("works", help="official works dump TSV or TSV.gz")
    parser.add_argument("authors", help="official authors dump TSV or TSV.gz")
    parser.add_argument("output", help="new SQL file for D1 after migration 0024")
    args = parser.parse_args()
    with open(args.books, encoding="utf-8-sig") as stream:
        books = json.load(stream)
    wanted_isbns = {isbn13(book.get("isbn")) for book in books} - {""}
    wanted_titles = {normalize(book.get("title") or "") for book in books if not isbn13(book.get("isbn"))} - {""}
    if not wanted_isbns and not wanted_titles:
        parser.error("Provide a title or valid ISBN.")
    editions = []
    for key, row in records(args.editions):
        if not re.fullmatch(r"/books/OL[1-9][0-9]{0,15}M", key) or not isinstance(row.get("title"), str):
            continue
        numbers = sorted({isbn13(isbn) for isbn in texts((row.get("isbn_13") or []) + (row.get("isbn_10") or []), 40)} - {""})
        if not wanted_isbns.intersection(numbers) and normalize(row["title"]) not in wanted_titles:
            continue
        editions.append((key, row, numbers))
        if len(editions) > 50000:
            parser.error("More than 50000 matches. Split the input into smaller title and ISBN lists.")
    work_ids = {key for _, row, _ in editions for key in keys(row.get("works"), "work")}
    works = dict(records(args.works, work_ids)) if work_ids else {}

    def authors(row):
        return keys(row.get("authors"), "author") or [
            key for work in keys(row.get("works"), "work") for key in keys(works.get(work, {}).get("authors"), "author")
        ]

    author_ids = {key for _, row, _ in editions for key in authors(row)}
    names = {key: row.get("name") for key, row in records(args.authors, author_ids)} if author_ids else {}
    with open(args.output, "x", encoding="utf-8") as out:
        for key, row, numbers in editions:
            work_subjects = [subject for work in keys(row.get("works"), "work") for subject in works.get(work, {}).get("subjects", []) or []]
            info = {
                "id": key.removeprefix("/books/"),
                "url": "https://openlibrary.org" + key,
                "title": row["title"].strip()[:240],
                "authors": texts([names.get(author) for author in authors(row)], 10),
                "isbns": numbers,
                "languages": texts([language.split("/")[-1] for language in keys(row.get("languages"), "language")], 12),
                "publishers": texts(row.get("publishers"), 8),
                "translators": texts([part[0] for value in texts(row.get("contributions"), 16)
                                      if (part := re.findall(r"^(.*),\s*(?:translator|译者)$", value, re.I))], 8),
                "subjects": texts((row.get("subjects") or []) + work_subjects, 12),
            }
            mapped = [literal(info["id"]), literal(normalize(info["title"])), literal(json.dumps(info, ensure_ascii=False))]
            print("INSERT INTO library_organizer_catalog_editions(edition_id,title_key,data) VALUES(" + ",".join(mapped)
                  + ") ON CONFLICT(edition_id) DO UPDATE SET title_key=excluded.title_key,data=excluded.data;", file=out)
            print("DELETE FROM library_organizer_catalog_isbns WHERE edition_id=" + mapped[0] + ";", file=out)
            for isbn in numbers:
                print("INSERT INTO library_organizer_catalog_isbns(isbn,edition_id) VALUES(" + literal(isbn) + "," + mapped[0] + ");", file=out)
    print(f"{len(editions)} editions written to {args.output}")


if __name__ == "__main__":
    main()
