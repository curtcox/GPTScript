/* The sample catalog. Generated from examples/catalog.json and examples/*.gpt by npm run examples. */
(() => {
  const catalog = [
    {
      "id": "hello-world",
      "label": "Hello GPTScript",
      "tags": [
        "basics",
        "prompt",
        "params"
      ],
      "description": "Minimal single-tool prompt with a typed Param and ${topic} interpolation.",
      "input": "URL-fragment web apps",
      "src": "Name: hello-gptscript\nDescription: Explains a topic with a crisp analogy and three practical takeaways.\nParam: topic: The subject to explain\n\nExplain ${topic} clearly for a curious developer.\nStart with one memorable analogy, then list three concrete takeaways."
    },
    {
      "id": "multi-tool-research",
      "label": "Multi-Tool Pipeline",
      "tags": [
        "multi-tool",
        "orchestration",
        "workflow"
      ],
      "description": "An entry coordinator delegating to separate outline and critique tools via --- blocks.",
      "input": "Local-first browser AI",
      "src": "Name: research-brief\nDescription: Coordinates an outline generator and a fact-checking editor to produce a crisp brief.\nTools: draft-outline, critique-draft\nParam: topic: Topic to research\n\nFirst call draft-outline with ${topic} to get a structured outline.\nNext call critique-draft to tighten the claims and remove fluff.\nReturn the final polished brief.\n\n---\nName: draft-outline\nDescription: Drafts a three-section outline for a topic.\nParam: topic: Subject to outline\n\nWrite a concise three-section outline (Problem, Core Idea, Tradeoffs) for: ${topic}.\n\n---\nName: critique-draft\nDescription: Reviews a draft outline for clarity, precision, and missing caveats.\nParam: draft: Draft text to review\n\nReview the following draft, highlight weak or vague points, and return a sharper revision:\n${draft}"
    },
    {
      "id": "structured-json",
      "label": "Structured JSON Extractor",
      "tags": [
        "json",
        "extraction",
        "deterministic"
      ],
      "description": "Uses JSON Response: true and Temperature: 0 to extract structured action items.",
      "input": "Priya will ship the v1.2 tag by Friday. Marco to update docs before Tuesday standup.",
      "src": "Name: extract-action-items\nDescription: Extracts structured JSON tasks, owners, and due dates from meeting notes.\nParam: notes: Raw meeting notes text\nJSON Response: true\nTemperature: 0\n\nRead the meeting notes below and return strictly valid JSON with this exact shape:\n{\"summary\":\"string\",\"actions\":[{\"owner\":\"string\",\"task\":\"string\",\"due\":\"string or null\"}]}\n\nMeeting notes:\n${notes}"
    },
    {
      "id": "workspace-editor",
      "label": "Virtual Workspace Assistant",
      "tags": [
        "sys-tools",
        "files",
        "workspace"
      ],
      "description": "Reads and writes files in the bundled virtual workspace using sys.ls, sys.read, sys.write, and sys.time.now.",
      "files": {
        "release-notes.txt": "v1.4.0\n- Added QR code scanner\n- Added IndexedDB local library\n- Improved mobile tab keyboard navigation\n"
      },
      "src": "Name: workspace-assistant\nDescription: Inspects virtual workspace files and writes a formatted changelog summary.\nTools: sys.ls, sys.read, sys.write, sys.time.now\n\n1. List the files in the workspace using sys.ls.\n2. Read the release notes file using sys.read.\n3. Get the current timestamp with sys.time.now.\n4. Write a clean Markdown summary to summary.md using sys.write, then confirm what you wrote."
    },
    {
      "id": "interactive-chat",
      "label": "Interactive Tutor Agent",
      "tags": [
        "chat",
        "agent",
        "interactive"
      ],
      "description": "Multi-turn Chat: true agent with a sub-tool for generating quick quiz questions.",
      "src": "Name: socratic-tutor\nDescription: Interactive multi-turn coding tutor that guides the learner with questions and quick quizzes.\nTools: make-quiz\nChat: true\n\nYou are a patient Socratic tutor helping someone learn GPTScript.\nGreet the learner briefly and ask what they would like to build or understand.\nWhen the learner asks for practice, call make-quiz to generate a short question.\n\n---\nName: make-quiz\nDescription: Creates one short multiple-choice question on a GPTScript concept.\nParam: concept: The concept to test\n\nWrite one concise multiple-choice question (A, B, C) about ${concept}, without revealing the answer yet."
    },
    {
      "id": "context-and-shared-tools",
      "label": "Context & Shared Tools",
      "tags": [
        "context",
        "sys-echo",
        "composition"
      ],
      "description": "Injects writing rules via #!sys.echo Context and shares sys.time.now via Share Tools.",
      "input": "v2.0.0",
      "src": "Name: release-announcer\nDescription: Uses shared context rules and shared tools to draft a concise release note.\nContext: style-guide\nParam: version: Release version string\n\nWrite a short release announcement for version ${version}.\nInclude today's UTC date using the shared time tool.\n\n---\nName: style-guide\nDescription: Supplies writing style constraints and shares sys.time.now with callers.\nShare Tools: sys.time.now\n#!sys.echo\nStyle rules:\n- Maximum 4 bullet points.\n- Active voice, no marketing hype.\n- Always include the exact UTC date from sys.time.now."
    },
    {
      "id": "js-tool-calculator",
      "label": "Sandboxed JavaScript Tool",
      "tags": [
        "javascript",
        "sandbox",
        "multi-tool"
      ],
      "description": "Pairs LLM planning with an exact #!/usr/bin/env node calculator running in an opaque worker sandbox.",
      "input": "hosting:24, domain:12, storage:15, coffee:29",
      "src": "Name: budget-planner\nDescription: Combines LLM planning with a deterministic sandboxed JavaScript calculator tool.\nTools: calculate-budget\nParam: items: Comma-separated item:cost pairs (e.g. hosting:24, domain:12, coffee:18)\n\nCall calculate-budget with ${items} to compute exact totals and percentages.\nThen present a clear summary table and suggest one way to trim 15%.\n\n---\nName: calculate-budget\nDescription: Computes exact item totals, percentages, and a 15% savings target in JavaScript.\nParam: items: Comma-separated item:cost pairs\n#!/usr/bin/env node\nconst pairs = String(args.items || '')\n  .split(',')\n  .map(part => part.trim())\n  .filter(Boolean)\n  .map(part => {\n    const [label, raw] = part.split(':');\n    return { label: (label || 'item').trim(), cost: Number(raw) || 0 };\n  });\nconst total = pairs.reduce((sum, item) => sum + item.cost, 0);\nconst breakdown = pairs.map(item => ({\n  ...item,\n  percent: total ? Number(((item.cost / total) * 100).toFixed(1)) : 0,\n}));\nconsole.log(JSON.stringify({ total: Number(total.toFixed(2)), target15PctCut: Number((total * 0.15).toFixed(2)), breakdown }, null, 2));"
    },
    {
      "id": "web-page-summarizer",
      "label": "Web Page Summarizer",
      "tags": [
        "http",
        "sys-tools",
        "web"
      ],
      "description": "Uses sys.http.html2text to fetch a CORS-enabled public HTTPS page and summarize it.",
      "input": "https://docs.gptscript.ai/",
      "src": "Name: web-summarizer\nDescription: Fetches a public HTTPS page with sys.http.html2text and produces a concise brief.\nTools: sys.http.html2text\nParam: url: Public HTTPS URL that permits browser CORS\n\nFetch ${url} using sys.http.html2text.\nSummarize the main purpose of the page in 3 bullet points and list any key links or terms mentioned."
    }
  ];

  const GPTScriptExamples = { catalog };
  if (typeof module !== 'undefined' && module.exports) module.exports = GPTScriptExamples;
  else globalThis.GPTScriptExamples = GPTScriptExamples;
})();
