import torch
from transformers import AutoTokenizer, AutoModelForTokenClassification

def download_model(model_name):
    print(f"Downloading {model_name}...")
    AutoTokenizer.from_pretrained(model_name)
    AutoModelForTokenClassification.from_pretrained(model_name)
    print(f"Finished downloading {model_name}")

if __name__ == "__main__":
    download_model("yashpwr/resume-ner-bert-v2")
