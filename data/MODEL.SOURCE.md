# Embedding model source

The local keyword pipeline (`src/lib/keyword-quality/embedder.ts`) downloads this model at
run time into `HF_CACHE_DIR` (default `.cache/hf`); it is not committed to the repo.

- Model id: `Xenova/multilingual-e5-small` (`DEFAULT_MODEL_ID` in `src/lib/keyword-quality/config.ts`)
  - https://huggingface.co/Xenova/multilingual-e5-small
  - ONNX conversion of `intfloat/multilingual-e5-small` for Transformers.js
    (repo card: "https://huggingface.co/intfloat/multilingual-e5-small with ONNX weights to be
    compatible with Transformers.js"; card metadata `base_model: intfloat/multilingual-e5-small`).
- Base model: `intfloat/multilingual-e5-small`
  - https://huggingface.co/intfloat/multilingual-e5-small
  - Paper: "Multilingual E5 Text Embeddings: A Technical Report", https://arxiv.org/abs/2402.05672
- Licence: **MIT**. Verified from the Hugging Face API
  (https://huggingface.co/api/models/intfloat/multilingual-e5-small returns `"license": "mit"`,
  tag `license:mit`). Licence text: https://opensource.org/license/mit
  - The `Xenova/multilingual-e5-small` repo declares no licence of its own (its API entry and
    card metadata have no `license` field); it is a format conversion of the MIT-licensed base
    model, so the base model's MIT terms are the ones relied on here.
- Quantization: q8 (`dtype: 'q8'` in the embedder, which Transformers.js resolves to `onnx/model_quantized.onnx`).
- Retrieved / licence checked: 2026-12-11.
- Licence fits the project's permissive-only rule (spec §5.4: MIT, Apache-2.0, BSD, CC0, CC-BY).
