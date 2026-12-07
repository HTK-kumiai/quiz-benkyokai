// Bank soal disajikan hanya untuk user login yang approved.
// JSON sumber ada di data/question-bank/ (di luar public/) dan dibundel ke Worker,
// jadi tidak bisa diunduh sebagai file statis tanpa login.
import q0 from "../data/question-bank/questions-sozai-kako.json" with { type: "json" };
import q1 from "../data/question-bank/questions-shisetsu-engei.json" with { type: "json" };
import q2 from "../data/question-bank/questions-shisetsu-engei-kinoko.json" with { type: "json" };
import q3 from "../data/question-bank/questions-kensetsu.json" with { type: "json" };
import q4 from "../data/question-bank/questions-rakuno.json" with { type: "json" };
import q5 from "../data/question-bank/questions-hatasaku-yasai.json" with { type: "json" };
import q6 from "../data/question-bank/questions-kunsei.json" with { type: "json" };
import q7 from "../data/question-bank/questions-ikurin.json" with { type: "json" };
import q8 from "../data/question-bank/questions-youton.json" with { type: "json" };
import q9 from "../data/question-bank/questions-tobi.json" with { type: "json" };
import q10 from "../data/question-bank/questions-katawaku-koji.json" with { type: "json" };
import q11 from "../data/question-bank/questions-tekkin-kumitate.json" with { type: "json" };
import q12 from "../data/question-bank/questions-yousetsu.json" with { type: "json" };
import q13 from "../data/question-bank/questions-pan-seizou.json" with { type: "json" };
import q14 from "../data/question-bank/questions-kanetsu-nama-suisan-kako.json" with { type: "json" };
import q15 from "../data/question-bank/questions-choumi-kakouhin-seizou.json" with { type: "json" };
import q16 from "../data/question-bank/questions-kanzume.json" with { type: "json" };
import q17 from "../data/question-bank/questions-gyuuton-bubun-niku-seizou.json" with { type: "json" };
import q18 from "../data/question-bank/questions-shokucho-shori-kako.json" with { type: "json" };
import q19 from "../data/question-bank/questions-kaigo.json" with { type: "json" };
import q20 from "../data/question-bank/questions-kikai-seizai.json" with { type: "json" };
import q21 from "../data/question-bank/questions-jidousha-seibi.json" with { type: "json" };
import q22 from "../data/question-bank/questions-shashutsu-seikei.json" with { type: "json" };
import q23 from "../data/question-bank/questions-seihon.json" with { type: "json" };

const QUESTION_BANK = {
  "sozai-kako": q0,
  "shisetsu-engei": q1,
  "shisetsu-engei-kinoko": q2,
  "kensetsu": q3,
  "rakuno": q4,
  "hatasaku-yasai": q5,
  "kunsei": q6,
  "ikurin": q7,
  "you-ton": q8,
  "tobi": q9,
  "katawaku-koji": q10,
  "tekkin-kumitate": q11,
  "yousetsu": q12,
  "pan-seizou": q13,
  "kanetsu-nama-suisan-kako": q14,
  "choumi-kakouhin-seizou": q15,
  "kanzume": q16,
  "gyuuton-bubun-niku-seizou": q17,
  "shokucho-shori-kako": q18,
  "kaigo": q19,
  "kikai-seizai": q20,
  "jidousha-seibi": q21,
  "shashutsu-seikei": q22,
  "seihon": q23,
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" },
  });
}

async function authorizedProfile(request, env) {
  const auth = request.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return null;
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/get_profile_access`, {
    method: "POST",
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      Authorization: auth,
      "Content-Type": "application/json",
    },
    body: "{}",
  });
  if (!res.ok) return null;
  const rows = await res.json().catch(() => null);
  const profile = Array.isArray(rows) ? rows[0] : rows;
  if (!profile) return null;
  if (profile.is_admin) return profile;
  if (profile.approval_status === "approved" && profile.group_active) return profile;
  return null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const match = url.pathname.match(/^\/api\/questions\/([a-z0-9-]+)$/);
    if (match) {
      if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
      const questions = QUESTION_BANK[match[1]];
      if (!questions) return json({ error: "Kategori tidak ditemukan" }, 404);
      const profile = await authorizedProfile(request, env);
      if (!profile) return json({ error: "Login diperlukan" }, 401);
      return json(questions);
    }
    if (url.pathname.startsWith("/api/")) return json({ error: "Tidak ditemukan" }, 404);
    return env.ASSETS.fetch(request);
  },
};
