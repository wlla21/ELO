import { useEffect, useRef, useState } from "react";
import symbolsData from "../backend/data/symbols.json";

interface Symbol {
  id: string;
  label: string;
  image: string;
}

interface AiSuggestion {
  sentence: string;
}

function isAiSuggestion(value: unknown): value is AiSuggestion {
  return (
    typeof value === "object" &&
    value !== null &&
    "sentence" in value &&
    typeof value.sentence === "string"
  );
}

const symbolsIndex: Symbol[] = symbolsData.symbols;

const ImageTalk = () => {
  const [selectedSymbols, setSelectedSymbols] = useState<Symbol[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const [typedMessage, setTypedMessage] = useState("");
  const [shouldRequestAi, setShouldRequestAi] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState<AiSuggestion | null>(null);
  const [aiStatus, setAiStatus] = useState<
    "idle" | "waiting" | "loading" | "ready" | "error"
  >("idle");
  const [aiError, setAiError] = useState("");
  const [isEditingSuggestion, setIsEditingSuggestion] = useState(false);
  const [suggestionDraft, setSuggestionDraft] = useState("");
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speechError, setSpeechError] = useState("");
  const activeUtterance = useRef<SpeechSynthesisUtterance | null>(null);

  useEffect(() => {
    const text =
      typedMessage.trim() ||
      selectedSymbols.map((symbol) => symbol.label).join(" ");
    if (!shouldRequestAi || !text) return;

    const controller = new AbortController();

    const timeout = window.setTimeout(async () => {
      setAiStatus("loading");
      try {
        const configuredApiUrl = import.meta.env.VITE_API_BASE_URL;
        if (import.meta.env.PROD && !configuredApiUrl) {
          throw new Error(
            "The AI backend is not connected yet. Set VITE_API_BASE_URL in GitHub repository variables.",
          );
        }
        const apiBaseUrl = (configuredApiUrl ?? "").replace(/\/$/, "");
        const response = await fetch(`${apiBaseUrl}/api/sentence`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text,
            selected_symbols: selectedSymbols.map((symbol) => symbol.label),
          }),
          signal: controller.signal,
        });
        const responseBody = await response.text();
        let result: unknown = null;
        if (responseBody.trim()) {
          try {
            result = JSON.parse(responseBody) as unknown;
          } catch {
            throw new Error(
              response.ok
                ? "The AI backend returned an invalid response. Please try again."
                : `The AI backend returned a non-JSON error (HTTP ${response.status}). Check the Render service and API URL.`,
            );
          }
        }

        if (!response.ok) {
          const detail =
            typeof result === "object" &&
            result !== null &&
            "detail" in result &&
            typeof result.detail === "string"
              ? result.detail
              : responseBody.trim()
                ? `The AI request failed (HTTP ${response.status}).`
                : `The AI backend returned an empty response (HTTP ${response.status}). Check that the Render service is running and VITE_API_BASE_URL is correct.`;
          throw new Error(detail);
        }

        if (!responseBody.trim()) {
          throw new Error("The AI backend returned an empty response.");
        }

        if (!isAiSuggestion(result)) {
          throw new Error("The AI assistant returned an invalid suggestion.");
        }

        setAiSuggestion(result);
        setSuggestionDraft(result.sentence);
        setIsEditingSuggestion(false);
        setAiStatus("ready");
      } catch (error) {
        if (controller.signal.aborted) return;
        setAiError(
          error instanceof Error
            ? error.message
            : "The AI assistant could not create a suggestion.",
        );
        setAiStatus("error");
      }
    }, 700);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [selectedSymbols, shouldRequestAi, typedMessage]);

  const sentence = [
    ...selectedSymbols.map((symbol) => symbol.label),
    typedMessage.trim(),
  ]
    .filter(Boolean)
    .join(" ");

  useEffect(() => {
    return () => {
      activeUtterance.current = null;
      if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }, [sentence]);

  const totalPages = Math.ceil(symbolsIndex.length / itemsPerPage);

  const startIndex = (currentPage - 1) * itemsPerPage;

  const currentSymbols = symbolsIndex.slice(
    startIndex,
    startIndex + itemsPerPage,
  );

  const handleItemsPerPageChange = (value: number) => {
    setItemsPerPage(value);
    setCurrentPage(1);
  };

  const visiblePages = () => {
    const pages: number[] = [];
    const start = Math.max(1, currentPage - 2);
    const end = Math.min(totalPages, currentPage + 2);

    for (let i = start; i <= end; i++) {
      pages.push(i);
    }

    return pages;
  };

  const toggleSymbol = (symbol: Symbol) => {
    const alreadySelected = selectedSymbols.some(
      (item) => item.id === symbol.id,
    );
    if (!alreadySelected && selectedSymbols.length >= 20) {
      setAiError("Select up to 20 picture tiles for one sentence.");
      setAiStatus("error");
      return;
    }

    const nextSymbols = alreadySelected
      ? selectedSymbols.filter((item) => item.id !== symbol.id)
      : [...selectedSymbols, symbol];

    setAiSuggestion(null);
    setIsEditingSuggestion(false);
    setAiError("");
    setSelectedSymbols(nextSymbols);
    const shouldSuggest =
      nextSymbols.length > 0 || typedMessage.trim().length >= 3;
    setShouldRequestAi(shouldSuggest);
    setAiStatus(shouldSuggest ? "waiting" : "idle");
  };

  const handleTypedMessageChange = (value: string) => {
    setTypedMessage(value);
    setShouldRequestAi(
      value.trim().length >= 3 || selectedSymbols.length > 0,
    );
    setAiSuggestion(null);
    setIsEditingSuggestion(false);
    setAiError("");
    const shouldSuggest =
      value.trim().length >= 3 || selectedSymbols.length > 0;
    setAiStatus(shouldSuggest ? "waiting" : "idle");
  };

  const applyAiSuggestionText = (value: string) => {
    setTypedMessage(value);
    setSelectedSymbols([]);
    setShouldRequestAi(false);
    setAiSuggestion(null);
    setIsEditingSuggestion(false);
    setAiError("");
    setAiStatus("idle");
  };

  const speakSentence = () => {
    if (!("speechSynthesis" in window)) {
      setSpeechError("Text-to-speech is not available in this browser.");
      return;
    }

    activeUtterance.current = null;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(sentence);
    activeUtterance.current = utterance;
    utterance.onend = () => {
      if (activeUtterance.current === utterance) {
        activeUtterance.current = null;
        setIsSpeaking(false);
      }
    };
    utterance.onerror = (event) => {
      if (activeUtterance.current !== utterance) return;

      activeUtterance.current = null;
      setIsSpeaking(false);
      if (event.error !== "canceled" && event.error !== "interrupted") {
        setSpeechError("Could not speak this sentence. Please try again.");
      }
    };

    setSpeechError("");
    setIsSpeaking(true);
    window.speechSynthesis.speak(utterance);
  };

  const stopSpeaking = () => {
    if ("speechSynthesis" in window) {
      activeUtterance.current = null;
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  };

  return (
    <main className="min-h-screen bg-slate-950 p-6 text-white">
      <h1 className="animate-fade-up mb-6 text-2xl font-bold">Image Talk</h1>

      {/* Sentence Builder */}
      <section className="animate-fade-up mb-8 rounded-xl border border-slate-700 bg-slate-900 p-5">
        <h2 className="mb-3 text-lg font-semibold text-white">Your Sentence</h2>

        <p aria-live="polite" className="min-h-10 text-white">
          {sentence || "Select symbols or type a message to build your sentence..."}
        </p>

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={speakSentence}
            disabled={!sentence.trim() || !("speechSynthesis" in window)}
            className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Speak sentence
          </button>
          <button
            type="button"
            onClick={stopSpeaking}
            disabled={!isSpeaking}
            className="rounded-lg border border-slate-600 px-4 py-2 text-sm font-medium text-slate-200 transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Stop speaking
          </button>
        </div>
        {speechError && (
          <p className="mt-2 text-sm text-rose-300" role="alert">
            {speechError}
          </p>
        )}
        {!("speechSynthesis" in window) && (
          <p className="mt-2 text-sm text-slate-400" role="status">
            Text-to-speech is not available in this browser.
          </p>
        )}

        <label
          htmlFor="messageInbox"
          className="mb-2 mt-5 block text-sm font-medium text-slate-200"
        >
          Message inbox
        </label>
        <textarea
          id="messageInbox"
          value={typedMessage}
          onChange={(event) => handleTypedMessageChange(event.target.value)}
          maxLength={500}
          rows={2}
          placeholder="Type what you want to say..."
          className="w-full resize-y rounded-lg border border-slate-700 bg-slate-950 p-3 text-white outline-none transition placeholder:text-slate-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/30"
        />
        <p className="mt-2 text-xs text-slate-400">
          Select picture tiles or type a message to get an AI sentence
          suggestion. Your text is sent to Groq for processing.
        </p>

        {aiStatus !== "idle" && (
          <div
            aria-live="polite"
            className="mt-4"
            role={aiStatus === "error" ? "alert" : "status"}
          >
            {(aiStatus === "waiting" || aiStatus === "loading") && (
              <p className="animate-pulse text-sm text-blue-300">
                {aiStatus === "waiting"
                  ? "Getting ready..."
                  : "Thinking of a helpful sentence..."}
              </p>
            )}
            {aiStatus === "error" && (
              <p className="text-sm text-rose-300">{aiError}</p>
            )}
            {aiStatus === "ready" && aiSuggestion && (
              <div className="animate-fade-up rounded-lg border border-blue-800 bg-blue-950/50 p-4">
                <h3 className="mb-2 text-sm font-semibold text-blue-200">
                  AI sentence suggestion
                </h3>
                {isEditingSuggestion ? (
                  <textarea
                    aria-label="Edit suggested sentence"
                    value={suggestionDraft}
                    onChange={(event) => setSuggestionDraft(event.target.value)}
                    maxLength={300}
                    rows={2}
                    className="w-full resize-y rounded-lg border border-slate-700 bg-slate-950 p-3 text-white outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/30"
                  />
                ) : (
                  <p className="text-sm text-white">
                    {aiSuggestion.sentence}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (isEditingSuggestion) {
                        setAiSuggestion({ sentence: suggestionDraft });
                      } else {
                        setSuggestionDraft(aiSuggestion.sentence);
                      }
                      setIsEditingSuggestion(!isEditingSuggestion);
                    }}
                    className="rounded-md border border-blue-400 px-3 py-2 text-sm font-medium text-blue-100 transition hover:bg-blue-900"
                  >
                    {isEditingSuggestion ? "Done editing" : "Edit"}
                  </button>
                  <button
                    type="button"
                    onClick={() => applyAiSuggestionText(suggestionDraft)}
                    disabled={!suggestionDraft.trim()}
                    className="rounded-md bg-blue-600 px-3 py-2 text-sm font-medium transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Accept
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="mt-3 flex items-center justify-between">
          <span className="text-sm text-slate-400">
            {selectedSymbols.length}/20 picture tiles selected
          </span>

          <button
            type="button"
            onClick={() => {
              setSelectedSymbols([]);
              setTypedMessage("");
              setShouldRequestAi(false);
              setAiSuggestion(null);
              setAiError("");
              setAiStatus("idle");
              setIsEditingSuggestion(false);
              setSuggestionDraft("");
            }}
            className="rounded-lg bg-red-600 px-4 py-2 text-sm text-white hover:bg-red-700"
          >
            Clear
          </button>
        </div>
      </section>

      {/* Symbol Grid */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
        {currentSymbols.map((symbol, index) => {
          const isSelected = selectedSymbols.some(
            (item) => item.id === symbol.id,
          );

          return (
            <button
              key={symbol.id}
              type="button"
              onClick={() => toggleSymbol(symbol)}
              aria-pressed={isSelected}
              style={{ animationDelay: `${Math.min(index, 8) * 35}ms` }}
              className={`flex min-h-32 flex-col items-center justify-center rounded-xl border p-4 text-center transition
                animate-pop-in
                ${
                  isSelected
                    ? "border-blue-400 bg-blue-900"
                    : "border-slate-700 bg-slate-900 hover:bg-slate-800"
                }`}
            >
              <img
                src={`${import.meta.env.BASE_URL}${symbol.image.replace(/^\/+/, "")}`}
                alt={symbol.label}
                className="mb-3 h-16 w-16 object-contain"
              />

              <span className="text-sm font-medium text-white">
                {symbol.label}
              </span>

              {isSelected && (
                <span className="mt-2 text-xs text-blue-300">Selected ✓</span>
              )}
            </button>
          );
        })}
      </div>

      {/* Professional Pagination */}
      <nav
        aria-label="Symbol page navigation"
        className="mt-10 flex flex-col items-center justify-between gap-5 rounded-2xl border border-slate-700 bg-slate-900/80 p-4 shadow-lg sm:flex-row"
      >
        {/* Page Information */}
        <div className="text-sm text-slate-400">
          Showing{" "}
          <span className="font-semibold text-white">
            {symbolsIndex.length === 0 ? 0 : startIndex + 1}
          </span>
          {" - "}
          <span className="font-semibold text-white">
            {Math.min(startIndex + itemsPerPage, symbolsIndex.length)}
          </span>
          {" of "}
          <span className="font-semibold text-white">
            {symbolsIndex.length}
          </span>
          {" symbols"}
        </div>

        {/* Page Controls */}
        <ul className="flex items-center gap-1">
          {/* Previous */}
          <li>
            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={currentPage === 1}
              className="flex h-9 items-center justify-center rounded-l-lg border border-slate-700 bg-slate-800 px-3 text-sm font-medium text-slate-300 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-30"
            >
              Previous
            </button>
          </li>

          {/* Page Numbers */}
          {visiblePages().map((page) => (
            <li key={page}>
              <button
                type="button"
                onClick={() => setCurrentPage(page)}
                aria-current={currentPage === page ? "page" : undefined}
                className={`flex h-9 w-9 items-center justify-center border text-sm font-medium transition
            ${
              currentPage === page
                ? "border-blue-500 bg-blue-600 text-white shadow-md shadow-blue-900/30"
                : "border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white"
            }`}
              >
                {page}
              </button>
            </li>
          ))}

          {/* Next */}
          <li>
            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage >= totalPages}
              className="flex h-9 items-center justify-center rounded-r-lg border border-slate-700 bg-slate-800 px-3 text-sm font-medium text-slate-300 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-30"
            >
              Next
            </button>
          </li>
        </ul>

        {/* Items Per Page */}
        <div className="flex items-center gap-3">
          <label
            htmlFor="itemsPerPage"
            className="whitespace-nowrap text-sm text-slate-400"
          >
            Show:
          </label>

          <select
            id="itemsPerPage"
            value={itemsPerPage}
            onChange={(e) => handleItemsPerPageChange(Number(e.target.value))}
            className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/30"
          >
            <option value={10}>10 per page</option>
            <option value={25}>25 per page</option>
            <option value={50}>50 per page</option>
            <option value={100}>100 per page</option>
          </select>
        </div>
      </nav>
    </main>
  );
};

export default ImageTalk;
