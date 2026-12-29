"""Natural language inference: does a statement entail, contradict or not settle a claim?"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Protocol

import numpy as np

from ..config import ModelSpec
from ..retrieval.models import MODEL_LOCK, device, local_path

NLI_MODELS = {
    "deberta-base-fever": ModelSpec(
        "MoritzLaurer/DeBERTa-v3-base-mnli-fever-anli", "6f5cf0a2b59cabb106aca4c287eed12e357e90eb", "MIT"
    ),
    "deberta-large-fever": ModelSpec(
        "MoritzLaurer/DeBERTa-v3-large-mnli-fever-anli-ling-wanli", "b3546ea6b0346eb6f8d5d68b13c7dc6d0376b3d7", "MIT"
    ),
    "deberta-base-nli": ModelSpec("cross-encoder/nli-deberta-v3-base", "6c749ce3425cd33b46d187e45b92bbf96ee12ec7", "Apache-2.0"),
    "deberta-small-nli": ModelSpec("cross-encoder/nli-deberta-v3-small", "fa2804872c3b4bd748f38c0185cc85775361e735", "Apache-2.0"),
}
ENTAIL, CONTRADICT, NEUTRAL = 0, 1, 2


class NLIModel(Protocol):
    def predict(self, premises: Sequence[str], hypothesis: str) -> np.ndarray:
        """Return an (n, 3) array of entailment, contradiction and neutral probabilities."""
        ...


class TransformerNLI:
    def __init__(self, key: str = "deberta-large-fever", *, batch_size: int = 16, max_length: int = 448) -> None:
        import torch
        from transformers import AutoModelForSequenceClassification, AutoTokenizer

        self.key, self.spec = key, NLI_MODELS[key]
        self._torch, self._device = torch, device()
        path = local_path(self.spec)
        self._tokenizer = AutoTokenizer.from_pretrained(path)
        # Half precision halves memory and time on a GPU. Scores moved by at most 0.003 in a spot check.
        dtype = torch.float32 if self._device == "cpu" else torch.float16
        model = AutoModelForSequenceClassification.from_pretrained(path, dtype=dtype)
        self._model = model.to(self._device).eval()
        self._batch_size, self._max_length = batch_size, max_length
        # Models disagree on label order, so read it from the config instead of assuming it.
        names = {name.lower(): int(i) for i, name in model.config.id2label.items()}
        self._order = [names["entailment"], names["contradiction"], names["neutral"]]

    def predict(self, premises: Sequence[str], hypothesis: str) -> np.ndarray:
        if not premises:
            return np.zeros((0, 3), dtype=np.float32)
        torch = self._torch
        by_length = sorted(range(len(premises)), key=lambda i: len(premises[i]))  # less padding per batch
        result = np.zeros((len(premises), 3), dtype=np.float32)
        with MODEL_LOCK, torch.inference_mode():
            for start in range(0, len(by_length), self._batch_size):
                batch = by_length[start : start + self._batch_size]
                encoded = self._tokenizer(
                    [premises[i] for i in batch], [hypothesis] * len(batch),
                    truncation="only_first", max_length=self._max_length, padding=True, return_tensors="pt",
                ).to(self._device)
                logits = self._model(**encoded).logits.float().cpu()
                result[batch] = torch.softmax(logits, dim=-1).numpy()[:, self._order]
        return result
