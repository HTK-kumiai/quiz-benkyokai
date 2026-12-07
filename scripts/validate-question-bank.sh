#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
QUESTION_BANK_DIR="$PROJECT_ROOT/data/question-bank"

TARGET="${1:-$QUESTION_BANK_DIR}"

node - "$TARGET" <<'NODE'
const fs = require("fs");
const path = require("path");

const target = process.argv[2];
const requiredFields = ["id", "level", "year", "question", "reading", "translation", "image", "answer", "explanation"];
const allowedLevels = new Set(["shokyu", "senmonkyu"]);
const allowedAnswers = new Set(["○", "×"]);

function collectJsonFiles(inputPath) {
  const stat = fs.statSync(inputPath);
  if (stat.isFile()) return [inputPath];
  const manifestPath = path.join(inputPath, "categories.json");
  if (fs.existsSync(manifestPath)) {
    const categories = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    if (!Array.isArray(categories) || !categories.length) throw new Error("Manifest kategori kosong");
    return categories.map((category) => path.join(inputPath, category.filename));
  }
  return fs.readdirSync(inputPath)
    .filter((name) => !name.startsWith(".") && name.endsWith(".json") && name !== "categories.json")
    .map((name) => path.join(inputPath, name));
}

function validateQuestionFile(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  const data = JSON.parse(raw);
  const errors = [];

  if (!Array.isArray(data)) {
    errors.push("root JSON harus array");
    return errors;
  }

  const seenIds = new Set();
  const seenQuestions = new Map();
  data.forEach((item, index) => {
    const label = `item #${index + 1}`;
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      errors.push(`${label}: harus object`);
      return;
    }

    for (const field of requiredFields) {
      if (!(field in item)) {
        errors.push(`${label}: field "${field}" tidak ada`);
      }
    }

    if (!Number.isInteger(item.id) || item.id <= 0) {
      errors.push(`${label}: id harus integer > 0`);
    } else if (seenIds.has(item.id)) {
      errors.push(`${label}: id duplikat ${item.id}`);
    } else {
      seenIds.add(item.id);
    }

    if (!allowedLevels.has(item.level)) {
      errors.push(`${label}: level harus shokyu atau senmonkyu`);
    }

    if (item.year !== null && (!Number.isInteger(item.year) || item.year < 2010 || item.year > 2100)) {
      errors.push(`${label}: year harus null (tidak diketahui) atau integer 2010-2100`);
    }

    if ("variant" in item && item.variant !== null && (typeof item.variant !== "string" || item.variant.trim() === "")) {
      errors.push(`${label}: variant harus null atau string non-kosong, mis. "1" untuk set 2023-1`);
    }

    if (typeof item.question !== "string" || item.question.trim() === "") {
      errors.push(`${label}: question wajib string non-kosong`);
    }

    if (typeof item.reading !== "string" || item.reading.trim() === "") {
      errors.push(`${label}: reading wajib string non-kosong`);
    } else if (/[0-9０-９]/.test(item.reading)) {
      errors.push(`${label}: reading tidak boleh mengandung angka digit, tulis cara bacanya`);
    }

    if (typeof item.translation !== "string" || item.translation.trim() === "") {
      errors.push(`${label}: translation wajib string non-kosong`);
    }

    if (typeof item.image !== "string") {
      errors.push(`${label}: image harus string`);
    }

    if (typeof item.question === "string" && item.question.trim() !== "") {
      const dupKey = [item.level, item.year, item.variant || "", item.question.replace(/\s+/g, "")].join("|");
      if (seenQuestions.has(dupKey)) {
        errors.push(`${label}: duplikat soal dalam set level+tahun+varian yang sama dengan item #${seenQuestions.get(dupKey)}`);
      } else {
        seenQuestions.set(dupKey, index + 1);
      }
    }

    if (item.type !== undefined && !["truefalse", "choice"].includes(item.type)) {
      errors.push(`${label}: type harus "truefalse" atau "choice"`);
    }

    if (item.type === "choice") {
      if (!Array.isArray(item.choices) || item.choices.length < 2 || item.choices.length > 4) {
        errors.push(`${label}: choices wajib array 2-4 opsi untuk soal pilihan ganda`);
      } else {
        item.choices.forEach((choice, choiceIndex) => {
          for (const field of ["text", "reading", "translation"]) {
            if (typeof choice?.[field] !== "string" || choice[field].trim() === "") {
              errors.push(`${label}: choices[${choiceIndex}].${field} wajib string non-kosong`);
            }
          }
          if (typeof choice?.reading === "string" && /[0-9０-９]/.test(choice.reading)) {
            errors.push(`${label}: choices[${choiceIndex}].reading tidak boleh mengandung angka digit`);
          }
        });
        if (!item.choices.some((_, choiceIndex) => String(choiceIndex + 1) === String(item.answer))) {
          errors.push(`${label}: answer pilihan ganda harus nomor opsi yang valid ("1"-"${item.choices.length}")`);
        }
      }
    } else if (!allowedAnswers.has(item.answer)) {
      errors.push(`${label}: answer harus ○ atau ×`);
    }

    if (typeof item.explanation !== "string" || item.explanation.trim() === "") {
      errors.push(`${label}: explanation wajib string non-kosong`);
    }
  });

  return errors;
}

const files = collectJsonFiles(target);
let totalErrors = 0;

for (const file of files) {
  const errors = validateQuestionFile(file);
  if (errors.length === 0) {
    console.log(`OK  ${file}`);
    continue;
  }
  totalErrors += errors.length;
  console.log(`ERR ${file}`);
  for (const error of errors) {
    console.log(`  - ${error}`);
  }
}

if (totalErrors > 0) {
  process.exitCode = 1;
}
NODE
