import React, { useState, useRef } from "react";
import mammoth from "mammoth";
import {
  Plus,
  Minus,
  RotateCw,
  ArrowLeft,
  ArrowRight,
  Sparkles,
  Shuffle,
  RefreshCw,
  Upload,
  X,
  FileText,
} from "lucide-react";

const INK = "#232622";
const KRAFT = "#E7DAC3";
const KRAFT_DARK = "#D8C6A4";
const CARD = "#FBF7EE";
const OXBLOOD = "#8C3B2E";
const TEAL = "#33564F";
const GREEN_BG = "#DDEEE7";
const RED_BG = "#F3DAD4";

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export default function FlashcardForge() {
  const [stage, setStage] = useState("setup"); // setup | loading | study | error
  const [topic, setTopic] = useState("");
  const [count, setCount] = useState(8);
  const [cards, setCards] = useState([]);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [quizSelected, setQuizSelected] = useState(null);
  const [score, setScore] = useState({ correct: 0, answered: 0 });

  const [file, setFile] = useState(null); // { name, type }
  const [pdfBase64, setPdfBase64] = useState(null);
  const [fileError, setFileError] = useState("");
  const [fileLoading, setFileLoading] = useState(false);
  const fileInputRef = useRef(null);

  const MIN = 3;
  const MAX = 50;

  function bump(delta) {
    setCount((c) => Math.min(MAX, Math.max(MIN, c + delta)));
  }

  function clearFile() {
    setFile(null);
    setPdfBase64(null);
    setFileError("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function handleFileChange(e) {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    setFileError("");
    const ext = f.name.split(".").pop().toLowerCase();

    if (ext === "txt" || ext === "md") {
      const reader = new FileReader();
      reader.onload = () => {
        setTopic((t) => (t.trim() ? t + "\n\n" + reader.result : String(reader.result)));
        setFile({ name: f.name, type: "text" });
        setPdfBase64(null);
      };
      reader.onerror = () => setFileError("Couldn't read that file.");
      reader.readAsText(f);
    } else if (ext === "docx") {
      setFileLoading(true);
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const result = await mammoth.extractRawText({ arrayBuffer: reader.result });
          setTopic((t) => (t.trim() ? t + "\n\n" + result.value : result.value));
          setFile({ name: f.name, type: "docx" });
          setPdfBase64(null);
        } catch (err) {
          setFileError("Couldn't read that Word file.");
        } finally {
          setFileLoading(false);
        }
      };
      reader.onerror = () => {
        setFileError("Couldn't read that Word file.");
        setFileLoading(false);
      };
      reader.readAsArrayBuffer(f);
    } else if (ext === "pdf") {
      const reader = new FileReader();
      reader.onload = () => {
        const base64 = String(reader.result).split(",")[1];
        setPdfBase64(base64);
        setFile({ name: f.name, type: "pdf" });
      };
      reader.onerror = () => setFileError("Couldn't read that PDF.");
      reader.readAsDataURL(f);
    } else {
      setFileError("Use a .txt, .docx, or .pdf file.");
    }
    e.target.value = "";
  }

  async function generate() {
    if (!topic.trim() && !pdfBase64) return;
    setStage("loading");
    setErrorMsg("");
    try {
      const sys = `You write concise study flashcards. Return ONLY a raw JSON array, no markdown fences, no commentary, no leading/trailing text. The array must contain exactly ${count} objects, each with keys "front", "back", and "options". "front" is a short question or term (max 12 words). "back" is a clear, concise correct answer (max 25 words). "options" is an array of exactly 4 short answer strings (max 12 words each) for a multiple-choice quiz: exactly one of the 4 must be an exact character-for-character match to "back", and the other three must be plausible but clearly incorrect distractors relevant to the same topic. Do not add letter labels like A/B/C/D to the options. Base the content on the material provided (pasted notes, an attached document, and/or a topic).`;

      const userContent = pdfBase64
        ? [
            {
              type: "document",
              source: { type: "base64", media_type: "application/pdf", data: pdfBase64 },
            },
            {
              type: "text",
              text: topic.trim()
                ? `Also incorporate these notes:\n${topic}`
                : "Generate the flashcards from the attached document.",
            },
          ]
        : `Topic / notes:\n${topic}`;

      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "claude-sonnet-4-6",
          max_tokens: 4000,
          system: sys,
          messages: [{ role: "user", content: userContent }],
        }),
      });
      const data = await response.json();
      const text = (data.content || [])
        .map((b) => (b.type === "text" ? b.text : ""))
        .join("\n")
        .trim();
      const clean = text.replace(/```json|```/g, "").trim();
      const firstBracket = clean.indexOf("[");
      const lastBracket = clean.lastIndexOf("]");
      const jsonSlice = clean.slice(firstBracket, lastBracket + 1);
      const parsed = JSON.parse(jsonSlice);
      if (!Array.isArray(parsed) || parsed.length === 0) throw new Error("empty");

      const withOptions = parsed.map((c) => {
        const opts =
          Array.isArray(c.options) && c.options.length === 4 ? c.options : [c.back, c.back, c.back, c.back];
        return { ...c, options: shuffle(opts) };
      });

      setCards(withOptions);
      setIndex(0);
      setFlipped(false);
      setQuizSelected(null);
      setScore({ correct: 0, answered: 0 });
      setStage("study");
    } catch (e) {
      setErrorMsg("Couldn't build the deck from that. Try rephrasing your topic or notes.");
      setStage("error");
    }
  }

  function next() {
    setFlipped(false);
    setQuizSelected(null);
    setIndex((i) => (i + 1) % cards.length);
  }
  function prev() {
    setFlipped(false);
    setQuizSelected(null);
    setIndex((i) => (i - 1 + cards.length) % cards.length);
  }
  function shuffleDeck() {
    setCards((prev) => shuffle(prev));
    setIndex(0);
    setFlipped(false);
    setQuizSelected(null);
  }

  function selectOption(i) {
    if (quizSelected !== null) return;
    setQuizSelected(i);
    const card = cards[index];
    const isCorrect = card.options[i].trim().toLowerCase() === card.back.trim().toLowerCase();
    setScore((s) => ({ correct: s.correct + (isCorrect ? 1 : 0), answered: s.answered + 1 }));
  }

  const canGenerate = (topic.trim() || pdfBase64) && stage !== "loading";

  return (
    <div
      style={{
        minHeight: "100vh",
        background: KRAFT,
        backgroundImage:
          "radial-gradient(circle at 1px 1px, rgba(35,38,34,0.06) 1px, transparent 0)",
        backgroundSize: "18px 18px",
        fontFamily: "'Source Sans Pro', ui-sans-serif, system-ui",
        color: INK,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        padding: "32px 16px 60px",
      }}
    >
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Bitter:wght@400;600;800&family=Source+Sans+3:wght@400;500;600&family=Space+Mono:wght@400;700&display=swap');
        * { box-sizing: border-box; }
        .ff-serif { font-family: 'Bitter', serif; }
        .ff-mono { font-family: 'Space Mono', monospace; }
        button { cursor: pointer; }
        .ff-btn { transition: transform 0.12s ease, box-shadow 0.12s ease; }
        .ff-btn:active { transform: translateY(2px); }
        .ff-card-face {
          backface-visibility: hidden;
          position: absolute;
          inset: 0;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .ff-opt:hover { filter: brightness(0.98); }
        input[type="range"].ff-range {
          -webkit-appearance: none;
          width: 100%;
          height: 4px;
          border-radius: 2px;
          background: ${KRAFT_DARK};
          outline: none;
        }
        input[type="range"].ff-range::-webkit-slider-thumb {
          -webkit-appearance: none;
          width: 16px;
          height: 16px;
          border-radius: 50%;
          background: ${OXBLOOD};
          border: 2px solid ${CARD};
          cursor: pointer;
        }
        input[type="range"].ff-range::-moz-range-thumb {
          width: 16px;
          height: 16px;
          border-radius: 50%;
          background: ${OXBLOOD};
          border: 2px solid ${CARD};
          cursor: pointer;
        }
        @media (prefers-reduced-motion: reduce) {
          .ff-flip-inner { transition: none !important; }
        }
      `}</style>

      {/* Header */}
      <div style={{ maxWidth: 560, width: "100%", marginBottom: 28 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 10, justifyContent: "center" }}>
          <span className="ff-mono" style={{ fontSize: 12, letterSpacing: 2, color: TEAL }}>
            No. 04 — STUDY DECK
          </span>
        </div>
        <h1
          className="ff-serif"
          style={{
            fontSize: 40,
            fontWeight: 800,
            textAlign: "center",
            margin: "6px 0 4px",
            color: INK,
          }}
        >
          Flashcard Forge
        </h1>
        <p style={{ textAlign: "center", color: "#5A5548", fontSize: 15, margin: 0 }}>
          Paste notes, upload a doc or PDF, or type a topic. Punch in how many cards. Drill.
        </p>
      </div>

      {stage === "setup" || stage === "loading" || stage === "error" ? (
        <div
          style={{
            width: "100%",
            maxWidth: 560,
            background: CARD,
            borderRadius: 4,
            border: `1px solid ${KRAFT_DARK}`,
            boxShadow: "0 2px 0 " + KRAFT_DARK + ", 0 18px 30px -20px rgba(0,0,0,0.35)",
            padding: 28,
            position: "relative",
          }}
        >
          {/* punch holes */}
          <div style={{ position: "absolute", left: 12, top: 20, bottom: 20, width: 10, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
            {[0, 1, 2].map((i) => (
              <div key={i} style={{ width: 10, height: 10, borderRadius: "50%", background: KRAFT, boxShadow: "inset 0 1px 2px rgba(0,0,0,0.3)" }} />
            ))}
          </div>

          <div style={{ paddingLeft: 22 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
              <label className="ff-mono" style={{ fontSize: 11, letterSpacing: 1.5, color: TEAL }}>
                TOPIC OR PASTED NOTES
              </label>

              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.md,.docx,.pdf"
                  onChange={handleFileChange}
                  style={{ display: "none" }}
                />
                <button
                  className="ff-btn"
                  onClick={() => fileInputRef.current && fileInputRef.current.click()}
                  disabled={fileLoading}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    background: "transparent",
                    border: `1.5px dashed ${KRAFT_DARK}`,
                    borderRadius: 4,
                    padding: "6px 10px",
                    fontSize: 12,
                    color: TEAL,
                    fontFamily: "'Space Mono', monospace",
                  }}
                >
                  <Upload size={13} />
                  {fileLoading ? "Reading…" : "Upload doc / PDF"}
                </button>
              </div>
            </div>

            {file && (
              <div
                style={{
                  marginTop: 8,
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  background: "#fff",
                  border: `1px solid ${KRAFT_DARK}`,
                  borderRadius: 3,
                  padding: "6px 10px",
                  fontSize: 13,
                }}
              >
                <FileText size={14} color={TEAL} />
                <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {file.name}
                  {file.type === "pdf" ? " (sent as-is to the model)" : ""}
                </span>
                <button
                  onClick={clearFile}
                  aria-label="Remove file"
                  style={{ background: "none", border: "none", padding: 2, display: "flex" }}
                >
                  <X size={14} color="#5A5548" />
                </button>
              </div>
            )}
            {fileError && <p style={{ color: OXBLOOD, fontSize: 13, marginTop: 6 }}>{fileError}</p>}

            <textarea
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g. The Krebs cycle, or paste your lecture notes here — or upload a file above..."
              rows={5}
              style={{
                width: "100%",
                marginTop: 10,
                padding: 12,
                fontSize: 15,
                fontFamily: "'Source Sans 3', sans-serif",
                border: `1.5px dashed ${KRAFT_DARK}`,
                borderRadius: 3,
                background: "#fff",
                color: INK,
                resize: "vertical",
                outline: "none",
              }}
              onFocus={(e) => (e.target.style.borderColor = OXBLOOD)}
              onBlur={(e) => (e.target.style.borderColor = KRAFT_DARK)}
            />

            <div style={{ marginTop: 22, display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
              <div style={{ minWidth: 200, flex: 1 }}>
                <label className="ff-mono" style={{ fontSize: 11, letterSpacing: 1.5, color: TEAL }}>
                  HOW MANY CARDS
                </label>
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8 }}>
                  <button
                    className="ff-btn"
                    onClick={() => bump(-1)}
                    aria-label="Fewer cards"
                    style={{
                      width: 34, height: 34, borderRadius: "50%",
                      border: `1.5px solid ${INK}`, background: CARD,
                      display: "flex", alignItems: "center", justifyContent: "center",
                    }}
                  >
                    <Minus size={16} color={INK} />
                  </button>
                  <input
                    type="number"
                    min={MIN}
                    max={MAX}
                    value={count}
                    onChange={(e) => {
                      const v = parseInt(e.target.value, 10);
                      if (!isNaN(v)) setCount(Math.min(MAX, Math.max(MIN, v)));
                    }}
                    className="ff-serif"
                    style={{
                      width: 62, textAlign: "center", fontSize: 26, fontWeight: 800,
                      color: OXBLOOD, border: `2px solid ${INK}`, borderRadius: 4,
                      padding: "2px 4px", background: "#fff",
                    }}
                  />
                  <button
                    className="ff-btn"
                    onClick={() => bump(1)}
                    aria-label="More cards"
                    style={{
                      width: 34, height: 34, borderRadius: "50%",
                      border: `1.5px solid ${INK}`, background: CARD,
                      display: "flex", alignItems: "center", justifyContent: "center",
                    }}
                  >
                    <Plus size={16} color={INK} />
                  </button>
                </div>
                <input
                  type="range"
                  className="ff-range"
                  min={MIN}
                  max={MAX}
                  value={count}
                  onChange={(e) => setCount(parseInt(e.target.value, 10))}
                  style={{ marginTop: 12, maxWidth: 220 }}
                />
                <div className="ff-mono" style={{ fontSize: 10, color: "#8a8267", marginTop: 4 }}>
                  {MIN}–{MAX} CARDS
                </div>
              </div>

              <button
                className="ff-btn"
                onClick={generate}
                disabled={!canGenerate}
                style={{
                  display: "flex", alignItems: "center", gap: 8,
                  background: canGenerate ? OXBLOOD : "#B8A98F",
                  color: "#FBF7EE",
                  border: "none",
                  borderRadius: 4,
                  padding: "14px 22px",
                  fontSize: 15,
                  fontWeight: 600,
                  boxShadow: canGenerate ? "0 3px 0 #5e2519" : "none",
                }}
              >
                {stage === "loading" ? (
                  <>
                    <RefreshCw size={16} className="ff-spin" style={{ animation: "spin 1s linear infinite" }} />
                    Building deck…
                  </>
                ) : (
                  <>
                    <Sparkles size={16} />
                    Forge {count} cards
                  </>
                )}
              </button>
            </div>

            {stage === "error" && (
              <p style={{ marginTop: 16, color: OXBLOOD, fontSize: 14 }}>{errorMsg}</p>
            )}
          </div>
          <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
        </div>
      ) : (
        <StudyView
          cards={cards}
          index={index}
          flipped={flipped}
          setFlipped={setFlipped}
          next={next}
          prev={prev}
          shuffleDeck={shuffleDeck}
          onNewDeck={() => setStage("setup")}
          quizSelected={quizSelected}
          selectOption={selectOption}
          score={score}
        />
      )}

      <p className="ff-mono" style={{ marginTop: 28, fontSize: 11, color: "#8a8267", textAlign: "center" }}>
        {stage === "study"
          ? "TAP CARD TO FLIP · USE ARROWS TO MOVE · PICK AN ANSWER BELOW"
          : "PASTE NOTES, UPLOAD A DOC OR PDF, OR TYPE A TOPIC — THE DECK ADAPTS"}
      </p>
    </div>
  );
}

function StudyView({ cards, index, flipped, setFlipped, next, prev, shuffleDeck, onNewDeck, quizSelected, selectOption, score }) {
  const card = cards[index];

  return (
    <div style={{ width: "100%", maxWidth: 460, display: "flex", flexDirection: "column", alignItems: "center" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", marginBottom: 14 }}>
        <div className="ff-mono" style={{ fontSize: 12, color: "#5A5548" }}>
          CARD {index + 1} / {cards.length}
        </div>
        <div className="ff-mono" style={{ fontSize: 12, color: TEAL }}>
          SCORE {score.correct} / {score.answered}
        </div>
      </div>

      <div
        onClick={() => setFlipped((f) => !f)}
        style={{ width: "100%", height: 260, perspective: 1200, cursor: "pointer" }}
      >
        <div
          className="ff-flip-inner"
          style={{
            position: "relative",
            width: "100%",
            height: "100%",
            transformStyle: "preserve-3d",
            transition: "transform 0.45s cubic-bezier(.4,.2,.2,1)",
            transform: flipped ? "rotateY(180deg)" : "rotateY(0deg)",
          }}
        >
          <div
            className="ff-card-face"
            style={{
              background: CARD,
              border: `1.5px solid ${INK}`,
              borderRadius: 6,
              boxShadow: "0 3px 0 " + KRAFT_DARK + ", 0 18px 30px -18px rgba(0,0,0,0.4)",
              padding: 28,
            }}
          >
            <div style={{ textAlign: "center" }}>
              <div className="ff-mono" style={{ fontSize: 10, letterSpacing: 2, color: TEAL, marginBottom: 12 }}>
                FRONT
              </div>
              <div className="ff-serif" style={{ fontSize: 22, fontWeight: 600, color: INK, lineHeight: 1.3 }}>
                {card.front}
              </div>
            </div>
          </div>
          <div
            className="ff-card-face"
            style={{
              background: TEAL,
              border: `1.5px solid ${INK}`,
              borderRadius: 6,
              boxShadow: "0 3px 0 #22403a, 0 18px 30px -18px rgba(0,0,0,0.4)",
              padding: 28,
              transform: "rotateY(180deg)",
            }}
          >
            <div style={{ textAlign: "center" }}>
              <div className="ff-mono" style={{ fontSize: 10, letterSpacing: 2, color: "#CFE0DB", marginBottom: 12 }}>
                BACK
              </div>
              <div className="ff-serif" style={{ fontSize: 18, fontWeight: 500, color: "#FBF7EE", lineHeight: 1.4 }}>
                {card.back}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 22 }}>
        <IconBtn onClick={prev} label="Previous card">
          <ArrowLeft size={18} color={INK} />
        </IconBtn>
        <IconBtn onClick={() => setFlipped((f) => !f)} label="Flip card">
          <RotateCw size={18} color={INK} />
        </IconBtn>
        <IconBtn onClick={shuffleDeck} label="Shuffle deck">
          <Shuffle size={18} color={INK} />
        </IconBtn>
        <IconBtn onClick={next} label="Next card">
          <ArrowRight size={18} color={INK} />
        </IconBtn>
      </div>

      {/* Multiple choice quiz */}
      <div style={{ width: "100%", marginTop: 26 }}>
        <div className="ff-mono" style={{ fontSize: 11, letterSpacing: 1.5, color: TEAL, marginBottom: 10, textAlign: "center" }}>
          TEST YOURSELF
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {card.options.map((opt, i) => {
            const isCorrectOpt = opt.trim().toLowerCase() === card.back.trim().toLowerCase();
            const isSelected = quizSelected === i;
            let bg = "#fff";
            let border = KRAFT_DARK;
            if (quizSelected !== null) {
              if (isCorrectOpt) {
                bg = GREEN_BG;
                border = TEAL;
              } else if (isSelected) {
                bg = RED_BG;
                border = OXBLOOD;
              }
            }
            return (
              <button
                key={i}
                className="ff-opt"
                onClick={() => selectOption(i)}
                disabled={quizSelected !== null}
                style={{
                  textAlign: "left",
                  padding: "12px 14px",
                  borderRadius: 4,
                  border: `1.5px solid ${border}`,
                  background: bg,
                  color: INK,
                  fontSize: 14,
                  fontFamily: "'Source Sans 3', sans-serif",
                  cursor: quizSelected === null ? "pointer" : "default",
                }}
              >
                {opt}
              </button>
            );
          })}
        </div>
        {quizSelected !== null && (
          <div
            className="ff-mono"
            style={{
              marginTop: 10,
              textAlign: "center",
              fontSize: 12,
              color:
                card.options[quizSelected].trim().toLowerCase() === card.back.trim().toLowerCase()
                  ? TEAL
                  : OXBLOOD,
            }}
          >
            {card.options[quizSelected].trim().toLowerCase() === card.back.trim().toLowerCase()
              ? "CORRECT"
              : "NOT QUITE — CORRECT ANSWER HIGHLIGHTED ABOVE"}
          </div>
        )}
      </div>

      <button
        onClick={onNewDeck}
        className="ff-btn"
        style={{
          marginTop: 24,
          background: "transparent",
          border: `1.5px dashed ${KRAFT_DARK}`,
          borderRadius: 4,
          padding: "10px 18px",
          fontSize: 13,
          color: "#5A5548",
          fontFamily: "'Space Mono', monospace",
        }}
      >
        ← Forge a new deck
      </button>
    </div>
  );
}

function IconBtn({ onClick, label, children }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      className="ff-btn"
      style={{
        width: 42, height: 42, borderRadius: "50%",
        border: `1.5px solid ${INK}`, background: "#FBF7EE",
        display: "flex", alignItems: "center", justifyContent: "center",
        boxShadow: "0 2px 0 " + KRAFT_DARK,
      }}
    >
      {children}
    </button>
  );
}
