import { visitorText, type VisitorReply, type VisitorSource } from "@/lib/ai/visitor-chat";

/**
 * The model's output as the visitor gets it. Off the topic: none of the model's words. On the public site an answer that names no fact
 * it is built on is not shown either (the page then says that the answer is not in the texts). The links come from the source's own list.
 */
export function visitorReply<Link>(output: { onTopic: boolean; answer: string; refs: string[]; draft?: string }, source: VisitorSource<Link>, left: number): VisitorReply<Link> {
  if (!output.onTopic) return { outcome: "off-topic", answer: "", citations: [], left };
  const refs = [...new Set(output.refs.map((ref) => ref.replace(/[[\]\s]/g, "")))];
  const draft = source.draft ? visitorText(output.draft ?? "") : "";
  const answer = visitorText(output.answer);
  const known = refs.some((ref) => source.text.includes(`[${ref}]`));
  if (!answer || (source.grounded && !known)) return { outcome: "missing", answer: "", citations: [], left, ...(draft ? { draft } : {}) };
  const citations: Link[] = [];
  for (const ref of refs) { const link = source.links.get(ref); if (link && !citations.some((item) => JSON.stringify(item) === JSON.stringify(link))) citations.push(link); }
  return { outcome: "answer", answer, citations, left, ...(draft ? { draft } : {}) };
}
