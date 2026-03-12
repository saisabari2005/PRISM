import requests
import json

# Check Ollama API for running models and GPU usage
r = requests.get("http://localhost:11434/api/ps")
data = r.json()
models = data.get("models", [])

if not models:
    print("NO MODELS LOADED IN OLLAMA")
else:
    for m in models:
        name = m.get("name", "?")
        size_mb = m.get("size", 0) // 1024 // 1024
        vram_mb = m.get("size_vram", 0) // 1024 // 1024
        family = m.get("details", {}).get("family", "?")
        quant = m.get("details", {}).get("quantization_level", "?")
        
        gpu_pct = (vram_mb / size_mb * 100) if size_mb > 0 else 0
        
        print(f"Model: {name}")
        print(f"  Family: {family}")
        print(f"  Quantization: {quant}")
        print(f"  Total Size: {size_mb} MB")
        print(f"  VRAM Used: {vram_mb} MB")
        print(f"  GPU Offload: {gpu_pct:.0f}%")
        
        if gpu_pct >= 99:
            print(f"  STATUS: 100% GPU")
        elif gpu_pct > 0:
            print(f"  STATUS: PARTIAL GPU ({gpu_pct:.0f}% GPU, {100-gpu_pct:.0f}% CPU)")
        else:
            print(f"  STATUS: 100% CPU (NO GPU!)")
