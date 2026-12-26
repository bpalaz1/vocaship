"""
VocaShip HQ - 9:16 (1080x1920) Dikey Reels / TikTok / Shorts FFmpeg Üretici
Örnek kullanım:
  python scripts/make_reel.py --audio vocaship-script-1.mp3 --video ekran_kaydi.mp4 --hook "İngilizce kelimeleri 3 günde unutma!" --cta "vocaship.com" --out reel_1.mp4
  python scripts/make_reel.py --audio vocaship-script-1.mp3 --hook "Online derslerde %88 hakediş!" --cta "vocaship.com" --out reel_canvas.mp4
"""

import argparse
import os
import platform
import shutil
import subprocess
import sys
import textwrap
from pathlib import Path
from typing import Optional


def _find_default_font() -> Optional[str]:
    system = platform.system().lower()
    candidates = []
    if system == "windows":
        candidates = [
            r"C:\Windows\Fonts\segoeuib.ttf",
            r"C:\Windows\Fonts\arialbd.ttf",
            r"C:\Windows\Fonts\arial.ttf",
        ]
    elif system == "darwin":
        candidates = [
            "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
            "/System/Library/Fonts/Helvetica.ttc",
        ]
    else:
        candidates = [
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
            "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf",
        ]
    for path in candidates:
        if os.path.exists(path):
            return path
    return None


def _escape_drawtext_text(value: str) -> str:
    """FFmpeg drawtext metin kaçışı."""
    escaped = value.replace("\\", "\\\\")
    escaped = escaped.replace(":", r"\:")
    escaped = escaped.replace("'", r"\'")
    escaped = escaped.replace("%", r"\%")
    return escaped


def _escape_drawtext_path(font_path: str) -> str:
    """Windows sürücü harfi (C:) dahil FFmpeg fontfile kaçışı."""
    normalized = font_path.replace("\\", "/")
    normalized = normalized.replace(":", r"\:")
    return normalized


def _wrap_lines(text: str, width: int = 26) -> str:
    cleaned = " ".join((text or "").strip().split())
    if not cleaned:
        return ""
    return "\n".join(textwrap.wrap(cleaned, width=width, break_long_words=False))


def build_reel(
    audio_path: str,
    out_path: str,
    hook_text: str,
    cta_text: str = "vocaship.com",
    video_path: Optional[str] = None,
    font_path: Optional[str] = None,
) -> Path:
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        raise RuntimeError(
            "Sistemde 'ffmpeg' bulunamadı. Lütfen FFmpeg kurup PATH'e ekleyin (örn: winget install Gyan.FFmpeg)."
        )

    audio_file = Path(audio_path).expanduser().resolve()
    if not audio_file.exists():
        raise FileNotFoundError(f"Ses dosyası bulunamadı: {audio_file}")

    output_file = Path(out_path).expanduser().resolve()
    output_file.parent.mkdir(parents=True, exist_ok=True)

    resolved_font = font_path or _find_default_font()
    font_opt = f"fontfile='{_escape_drawtext_path(resolved_font)}':" if resolved_font else ""

    wrapped_hook = _escape_drawtext_text(_wrap_lines(hook_text, width=24))
    wrapped_cta = _escape_drawtext_text(_wrap_lines(cta_text or "vocaship.com", width=30))

    draw_filters = [
        # Üst koyu bant + Kanca (Hook)
        "drawbox=x=0:y=0:w=1080:h=340:color=#070A12@0.88:t=fill",
        (
            f"drawtext={font_opt}text='{wrapped_hook}':fontcolor=white:fontsize=54:"
            "line_spacing=12:x=(w-text_w)/2:y=115:shadowcolor=black@0.7:shadowx=2:shadowy=2"
        ),
        # Alt koyu bant + CTA (vocaship.com)
        "drawbox=x=0:y=1640:w=1080:h=280:color=#070A12@0.90:t=fill",
        "drawbox=x=210:y=1700:w=660:h=96:color=#10B981@0.95:t=fill",
        (
            f"drawtext={font_opt}text='{wrapped_cta}':fontcolor=#070A12:fontsize=44:"
            "x=(w-text_w)/2:y=1726"
        ),
    ]

    if video_path:
        video_file = Path(video_path).expanduser().resolve()
        if not video_file.exists():
            raise FileNotFoundError(f"Video dosyası bulunamadı: {video_file}")

        # Ekran kaydını 1080x1920 koyu stüdyo tuvaline ortala ve oranını bozmadan yerleştir
        vf_chain = (
            "scale=1080:1300:force_original_aspect_ratio=decrease,"
            "pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=#070A12,"
            + ",".join(draw_filters)
        )
        cmd = [
            ffmpeg_bin,
            "-y",
            "-stream_loop",
            "-1",
            "-i",
            str(video_file),
            "-i",
            str(audio_file),
            "-vf",
            vf_chain,
            "-map",
            "0:v:0",
            "-map",
            "1:a:0",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-pix_fmt",
            "yuv420p",
            "-r",
            "30",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-shortest",
            "-movflags",
            "+faststart",
            str(output_file),
        ]
    else:
        # Video verilmezse sadece koyu stüdyo arka planı + metinler + MP3 seslendirme
        vf_chain = ",".join(draw_filters)
        cmd = [
            ffmpeg_bin,
            "-y",
            "-f",
            "lavfi",
            "-i",
            "color=c=#0B1120:s=1080x1920:r=30",
            "-i",
            str(audio_file),
            "-vf",
            vf_chain,
            "-map",
            "0:v:0",
            "-map",
            "1:a:0",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-shortest",
            "-movflags",
            "+faststart",
            str(output_file),
        ]

    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0:
        raise RuntimeError(f"FFmpeg hata kodu {proc.returncode}:\n{proc.stderr[-1000:]}")
    return output_file


def main() -> int:
    parser = argparse.ArgumentParser(
        description="VocaShip HQ 9:16 (1080x1920) Reels/Shorts FFmpeg Üretici"
    )
    parser.add_argument("--audio", required=True, help="Edge-TTS MP3 ses dosyası yolu")
    parser.add_argument("--video", default=None, help="Opsiyonel ekran kaydı videosu (.mp4/.mov/.webm)")
    parser.add_argument("--hook", required=True, help="Üst kanca (hook) metni")
    parser.add_argument("--cta", default="vocaship.com", help="Alt CTA metni (varsayılan: vocaship.com)")
    parser.add_argument("--out", default="vocaship_reel.mp4", help="Çıktı MP4 dosya yolu")
    parser.add_argument("--font", default=None, help="Opsiyonel TrueType (.ttf) font dosyası")
    args = parser.parse_args()

    try:
        out_file = build_reel(
            audio_path=args.audio,
            out_path=args.out,
            hook_text=args.hook,
            cta_text=args.cta,
            video_path=args.video,
            font_path=args.font,
        )
        print(f"Reel hazırlandı: {out_file}")
        return 0
    except Exception as exc:
        print(f"[make_reel.py Hata] {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
