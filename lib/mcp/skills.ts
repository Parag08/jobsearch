import { createHash } from "node:crypto";
import recordApplicationEvent from "./skills/record-application-event/SKILL.md?raw";
import prepareInterviewRound from "./skills/prepare-interview-round/SKILL.md?raw";
import weeklyPipelineReview from "./skills/weekly-pipeline-review/SKILL.md?raw";
import prepareApplication from "./skills/prepare-application/SKILL.md?raw";
import captureCvPoint from "./skills/capture-cv-point/SKILL.md?raw";

function skill(name: string, text: string) {
  // The catalog uses two YAML fields, with a JSON-quoted single-line description.
  const header = /^---\r?\nname: ([a-z0-9]+(?:-[a-z0-9]+)*)\r?\ndescription: (".*")\r?\n---\r?\n/.exec(text);
  if (!header || header[1] !== name || name.length > 64) throw new Error(`Invalid skill name or frontmatter: ${name}`);
  const description = JSON.parse(header[2]) as string;
  if (!description.trim() || description.length > 1024) throw new Error(`Invalid skill description: ${name}`);

  const uri = `skill://${name}/SKILL.md`;
  const mimeType = "text/markdown";
  return {
    entry: {
      uri,
      frontmatter: { name, description },
      resources: [{ uri, digest: `sha256:${createHash("sha256").update(text).digest("hex")}`, size: Buffer.byteLength(text) }],
    },
    resource: { uri, name, description, mimeType },
    contents: { uri, mimeType, text },
  };
}

const catalog = [
  skill("record-application-event", recordApplicationEvent),
  skill("prepare-interview-round", prepareInterviewRound),
  skill("weekly-pipeline-review", weeklyPipelineReview),
  skill("prepare-application", prepareApplication),
  skill("capture-cv-point", captureCvPoint),
];
const byUri = new Map(catalog.map((skill) => [skill.entry.uri, skill]));

export const SKILLS_EXTENSION = "io.modelcontextprotocol/skills";
export const skills = catalog.map(({ entry }) => entry);
export const skillResources = catalog.map(({ resource }) => resource);
export const skillAt = (uri: unknown) => typeof uri === "string" ? byUri.get(uri) : undefined;
