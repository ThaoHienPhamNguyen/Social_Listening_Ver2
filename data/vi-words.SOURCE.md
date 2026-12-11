# Vietnamese word list source

- Source: UVD-1 (Underthesea Vietnamese Dictionary), `data/data.txt`
- URL: https://huggingface.co/datasets/undertheseanlp/UVD-1 (file: https://huggingface.co/datasets/undertheseanlp/UVD-1/resolve/main/data/data.txt)
- Licence: Apache License 2.0 (dataset card metadata `license: apache-2.0`; card text: "The dataset is released under Apache 2.0."). Licence text: https://www.apache.org/licenses/LICENSE-2.0
- Attribution: Vietnamese headwords from UVD-1 by the undertheseanlp project, used under Apache-2.0.
- Retrieved: 2026-12-11

**Provenance caveat:** the Apache-2.0 grant rests on the dataset card's declaration only (the
repo has no separate LICENSE file), and the card does not state where the headwords
originally came from. If an upstream origin under a stricter licence surfaces, re-check this
choice before relying on it commercially.

## Modifications

This file is a **modified** version of UVD-1 `data/data.txt` (Apache-2.0 §4(b)):

- Normalised: NFC, lowercased, whitespace-collapsed, deduplicated.
- Filtered: kept entries of letters and spaces only, 1-4 syllables.
  72,546 raw lines -> 68,195 UVD-1 entries.
- Supplemented with project-authored entries missing from UVD-1 (9 entries, so the file
  has 68,204 lines in total):
  - finance terms: `nhà đầu tư`, `quỹ đầu tư`, `giá vàng` (sorted into the list);
  - common news compounds, appended at the end of the file: `vinh danh`, `tạm giam`,
    `giá xăng`, `siêu bão`, `tiền điện tử`, `chuyển đổi số`.
