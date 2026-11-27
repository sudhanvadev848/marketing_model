"""Download the three public UCI archives and keep the required data files."""

from io import BytesIO
from pathlib import Path
from urllib.request import urlopen
from zipfile import ZipFile


RAW_DIR = Path(__file__).resolve().parent / "data" / "raw"
DOWNLOADS = {
    "133/msnbc%2Bcom%2Banonymous%2Bweb%2Bdata.zip": (
        "msnbc990928.seq.gz",
    ),
    "468/online%2Bshoppers%2Bpurchasing%2Bintention%2Bdataset.zip": (
        "online_shoppers_intention.csv",
    ),
    "553/clickstream%2Bdata%2Bfor%2Bonline%2Bshopping.zip": (
        "e-shop clothing 2008.csv",
        "e-shop clothing 2008 data description.txt",
    ),
}


def main():
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    for archive, filenames in DOWNLOADS.items():
        missing = [name for name in filenames if not (RAW_DIR / name).is_file()]
        if not missing:
            continue

        url = f"https://archive.ics.uci.edu/static/public/{archive}"
        print(f"Downloading UCI dataset {archive.split('/')[0]}...", flush=True)
        with urlopen(url, timeout=30) as response:
            contents = BytesIO(response.read())
        with ZipFile(contents) as dataset:
            members = {Path(member).name: member for member in dataset.namelist()}
            for name in missing:
                if name not in members:
                    raise ValueError(f"The UCI archive is missing {name}")
                (RAW_DIR / name).write_bytes(dataset.read(members[name]))
                print(f"  Saved {name}")


if __name__ == "__main__":
    main()
