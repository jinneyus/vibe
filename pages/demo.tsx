import { useCallback, useState } from "react";

type DiagnosticResponse = {
  module: string;
  items: Array<{
    id: string;
    skill: string;
    difficulty: string;
    type: "short" | "mcq" | "match";
    stem: string;
    choices?: string[];
    answer: string | Record<string, string>;
    aliases?: string[];
    explain: string;
  }>;
};

type GradeResponse = {
  score: number;
  total: number;
  detail: Array<{ id: string; correct: boolean; skill: string; feedback: string }>;
  skill_summary: Array<{ skill: string; acc: number }>;
};

export default function DemoPage() {
  const [responses, setResponses] = useState<Record<string, unknown>>({});
  const [diagnostic, setDiagnostic] = useState<DiagnosticResponse | null>(null);
  const [grade, setGrade] = useState<GradeResponse | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const recordResult = useCallback((key: string, value: unknown) => {
    setResponses((prev) => ({ ...prev, [key]: value }));
  }, []);

  const callRecap = useCallback(async () => {
    setLoading("recap");
    setError(null);
    try {
      const res = await fetch("/api/recap", { method: "POST" });
      recordResult("recap", await res.json());
    } catch (err) {
      console.error(err);
      setError("recap 호출 실패");
    } finally {
      setLoading(null);
    }
  }, [recordResult]);

  const callDiagnostic = useCallback(async () => {
    setLoading("diagnostic");
    setError(null);
    try {
      const res = await fetch("/api/diagnostic", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ module: "m1_1" }) });
      const data = (await res.json()) as DiagnosticResponse;
      setDiagnostic(data);
      recordResult("diagnostic", data);
      return data;
    } catch (err) {
      console.error(err);
      setError("diagnostic 호출 실패");
      return null;
    } finally {
      setLoading(null);
    }
  }, [recordResult]);

  const callGrade = useCallback(async () => {
    setLoading("grade");
    setError(null);
    try {
      let currentDiagnostic = diagnostic;
      if (!currentDiagnostic) {
        currentDiagnostic = await callDiagnostic();
        if (!currentDiagnostic) throw new Error("diagnostic unavailable");
      }
      const userResponses = Object.fromEntries(
        currentDiagnostic.items.map((item) => [
          item.id,
          typeof item.answer === "string"
            ? item.answer
            : Object.entries(item.answer)
                .map(([key, value]) => `${key}=${value}`)
                .join(", ")
        ])
      );
      const res = await fetch("/api/grade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ module: currentDiagnostic.module, items: currentDiagnostic.items, responses: userResponses })
      });
      const data = (await res.json()) as GradeResponse;
      setGrade(data);
      recordResult("grade", data);
    } catch (err) {
      console.error(err);
      setError("grade 호출 실패");
    } finally {
      setLoading(null);
    }
  }, [callDiagnostic, diagnostic, recordResult]);

  const callLevel = useCallback(async () => {
    setLoading("level");
    setError(null);
    try {
      if (!grade) {
        await callGrade();
      }
      if (!grade) throw new Error("grade unavailable");
      const res = await fetch("/api/level", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ score: grade.score, total: grade.total, skill_summary: grade.skill_summary })
      });
      recordResult("level", await res.json());
    } catch (err) {
      console.error(err);
      setError("level 호출 실패");
    } finally {
      setLoading(null);
    }
  }, [callGrade, grade, recordResult]);

  const callRemedial = useCallback(async () => {
    setLoading("remedial");
    setError(null);
    try {
      if (!grade || !diagnostic) {
        await callGrade();
      }
      if (!grade) throw new Error("grade unavailable");
      const res = await fetch("/api/remedial", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          module: diagnostic?.module ?? "m1_1",
          detail: grade.detail,
          skill_summary: grade.skill_summary
        })
      });
      recordResult("remedial", await res.json());
    } catch (err) {
      console.error(err);
      setError("remedial 호출 실패");
    } finally {
      setLoading(null);
    }
  }, [callGrade, diagnostic, grade, recordResult]);

  return (
    <main style={{ padding: "2rem", fontFamily: "sans-serif" }}>
      <h1>교육 챗봇 데모</h1>
      <p>각 버튼을 눌러 API 호출 결과를 확인하세요.</p>
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "1rem" }}>
        <button onClick={callRecap} disabled={loading === "recap"}>Recap</button>
        <button onClick={callDiagnostic} disabled={loading === "diagnostic"}>Diagnostic</button>
        <button onClick={callGrade} disabled={loading === "grade"}>Grade</button>
        <button onClick={callLevel} disabled={loading === "level"}>Level</button>
        <button onClick={callRemedial} disabled={loading === "remedial"}>Remedial</button>
      </div>
      {error && <p style={{ color: "red" }}>{error}</p>}
      <pre style={{ maxHeight: "60vh", overflow: "auto", background: "#111", color: "#fafafa", padding: "1rem" }}>
        {JSON.stringify(responses, null, 2)}
      </pre>
    </main>
  );
}

