"""Test GPU availability for BERT NER."""
import torch

print("=" * 50)
print("GPU STATUS CHECK")
print("=" * 50)

print(f"PyTorch Version: {torch.__version__}")
print(f"CUDA Available: {torch.cuda.is_available()}")

if torch.cuda.is_available():
    print(f"GPU Device: {torch.cuda.get_device_name(0)}")
    print(f"GPU Memory: {torch.cuda.get_device_properties(0).total_memory / 1024**3:.1f} GB")
    print(f"CUDA Version: {torch.version.cuda}")
    print("[OK] GPU will be used for BERT inference (5-10x faster)")
else:
    print("[INFO] No GPU detected, using CPU")

print("=" * 50)
