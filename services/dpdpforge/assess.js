import { Parser } from "htmlparser2";
import { commencement, indiaDate } from "../../config/dpdp.js";
export const version = "notice-en-v1";
const { rules, act } = commencement.sources;
const checks = [
  [
    "Personal data categories",
    "Rule 3(b)(i)",
    rules,
    24,
    /\b(?:email address(?:es)?|phone numbers?|mobile numbers?|postal address(?:es)?|full name|ip address(?:es)?|location data|payment details|device identifiers?)\b/i,
  ],
  [
    "Purpose and service",
    "Rule 3(b)(ii)",
    rules,
    24,
    /\b(?:to|for)\s+(?:provid\w*|deliver\w*|process\w*|fulfil\w*|manag\w*|verif\w*|creat\w*|send\w*)\s+(?:[\w'-]+\s+){0,4}(?:orders?|accounts?|services?|payments?|requests?|updates?|identity|products?|newsletters?)\b/i,
  ],
  [
    "Consent withdrawal",
    "Rule 3(c)(i)",
    rules,
    25,
    /\b(?:withdraw|revoke|withdrawing|withdrawal of)\s+(?:(?:your|my|the|their|this)\s+)?consent\b/i,
  ],
  [
    "How to exercise rights",
    "Rule 14(1)(a)",
    rules,
    30,
    /\b(?:exercise (?:your |these )?rights|submit (?:a |your )?(?:privacy |rights? )?request|rights? request)\b/i,
  ],
  [
    "Privacy contact",
    "Rule 9",
    rules,
    27,
    /\b(?:privacy|grievance|dpo|data[-_.]?protection)[\w.+-]*@[\w.-]+\.[a-z]{2,}\b|\b(?:data protection officer|privacy contact)\b/i,
  ],
  [
    "Access to personal data",
    "Act §11(1)",
    act,
    9,
    /\b(?:access (?:to )?(?:your |my |their |the )?(?:personal )?(?:data|information)|right (?:of|to) access)\b/i,
  ],
  [
    "Correction and erasure",
    "Act §12(1)",
    act,
    10,
    /\b(?:correct(?:ion)?|rectif(?:y|ication)|update)\b[^.\n]{0,100}\b(?:eras(?:e|ure)|delet(?:e|ion))\b|\b(?:eras(?:e|ure)|delet(?:e|ion))\b[^.\n]{0,100}\b(?:correct(?:ion)?|rectif(?:y|ication)|update)\b/i,
  ],
  [
    "Grievance process",
    "Act §13(1)",
    act,
    10,
    /\b(?:grievance (?:redressal|officer|process|mechanism)|(?:raise|submit|lodge) (?:a |your )?(?:grievance|complaint))\b/i,
  ],
  [
    "Nomination",
    "Act §14(1)",
    act,
    10,
    /\b(?:nominate (?:a|an|another|one)|right (?:of|to) nominat(?:ion|e))\b/i,
  ],
  [
    "Complaint to the Board",
    "Rule 3(c)(iii)",
    rules,
    25,
    /\b(?:complain(?:t)?|approach|escalate)\b[^.\n]{0,90}\bdata protection board(?: of india)?\b/i,
  ],
];
export function visibleText(html) {
  const chunks = [];
  let hidden = 0;
  const parser = new Parser({
    onopentag(name, attrs) {
      if (
        hidden ||
        ["script", "style", "template", "noscript", "svg", "head"].includes(name) ||
        "hidden" in attrs ||
        attrs["aria-hidden"] === "true"
      )
        hidden++;
      else if (["p", "li", "br", "div", "section"].includes(name)) chunks.push("\n");
    },
    onclosetag() {
      if (hidden) hidden--;
    },
    ontext(text) {
      if (!hidden) chunks.push(text);
    },
  });
  parser.end(html);
  return chunks
    .join(" ")
    .replace(/[ \t]+/g, " ")
    .trim();
}
export function assess(text, now = new Date()) {
  const results = checks.map(([item, citation, source, page, pattern]) => {
    const hit = pattern.exec(text);
    const evidence = hit
      ? text.slice(Math.max(0, hit.index - 55), hit.index + hit[0].length + 55).trim()
      : null;
    return {
      item,
      citation,
      source: source + "#page=" + page,
      evidence,
      matched: hit?.[0] ?? null,
      status: hit ? "possibly present" : "not found",
    };
  });
  const missing = results.filter((r) => !r.matched);
  return {
    version,
    score: Math.round((100 * (results.length - missing.length)) / results.length),
    results,
    topMissing: missing.slice(0, 3).map((r) => r.item),
    commencement,
    badge: "Self-assessed with 0x8Acure on " + indiaDate(now),
  };
}
