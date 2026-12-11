# Vietnamese word list source

- Source: UVD-1 (Underthesea Vietnamese Dictionary), `data/data.txt`
- URL: https://huggingface.co/datasets/undertheseanlp/UVD-1 (file: https://huggingface.co/datasets/undertheseanlp/UVD-1/resolve/main/data/data.txt)
- Licence: Apache License 2.0 (dataset card metadata `license: apache-2.0`; card text: "The dataset is released under Apache 2.0.")
- Attribution: Vietnamese headwords from UVD-1 by the undertheseanlp project, used under Apache-2.0.
- Retrieved: 2026-12-11

## Normalisation

NFC, lowercased, whitespace-collapsed, deduplicated, letters and spaces only, 1-4 syllables
(72,546 raw lines -> 68,198 entries), plus a small hand-added supplement of finance
terms missing from UVD-1 (e.g. `nhà đầu tư`, `nhà đầu tư cá nhân`, `quỹ đầu tư`, `giá vàng`, `tỷ giá`).
The supplement is project-authored.
