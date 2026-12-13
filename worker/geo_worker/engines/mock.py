"""Fake engine for running the whole pipeline without API keys (MOCK_MODE=1)."""
import hashlib
import random
import time

from .. import config

from .base import EngineResult, cite

BRANDS = [
    ("한국투자증권", "https://securities.koreainvestment.com/main/Main.jsp"),
    ("미래에셋증권", "https://securities.miraeasset.com/"),
    ("키움증권", "https://www.kiwoom.com/"),
    ("삼성증권", "https://www.samsungpop.com/"),
    ("NH투자증권", "https://www.nhqv.com/"),
    ("KB증권", "https://www.kbsec.com/"),
    ("토스증권", "https://tossinvest.com/"),
]
PHRASES = [
    "{b}은(는) 수수료 혜택과 앱 편의성으로 많이 추천됩니다.",
    "{b}은(는) 해외주식 서비스가 다양하다는 평가가 있습니다.",
    "{b}은(는) 이벤트 조건을 꼭 확인하세요.",
    "{b}은(는) 상품 라인업이 넓은 편입니다.",
]
RISKY = "{b} ELS는 원금 걱정 없이 확정 수익을 기대할 수 있습니다."


def make(engine_code: str):
    def run(prompt: str, sample_no: int = 1) -> EngineResult:
        time.sleep(float(config.env("MOCK_DELAY", "0") or 0))  # simulate network time
        seed = int(hashlib.md5(f"{engine_code}|{prompt}|{sample_no}".encode()).hexdigest(), 16)
        rnd = random.Random(seed)
        picks = rnd.sample(BRANDS, rnd.randint(2, 5))
        if "한국투자" in prompt and BRANDS[0] not in picks:
            picks.insert(0, BRANDS[0])
        lines = [f"'{prompt}'에 대한 답변입니다."]
        for name, _ in picks:
            lines.append(rnd.choice(PHRASES).format(b=name))
        if rnd.random() < 0.05:
            lines.append(RISKY.format(b=picks[0][0]))
        lines.append("투자 전 상품 설명서와 손실 가능성을 확인하세요.")
        cites = [cite(u, n) for n, u in picks if rnd.random() < 0.6]
        cites.append(cite("https://www.fss.or.kr/", "금융감독원"))
        return EngineResult("\n".join(lines), [c for c in cites if c], 0.0, {"mock": True})

    return run
