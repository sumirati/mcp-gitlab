import { z } from "zod";
import { isReadOnly } from "./client.js";
import { projectOutput, jsonToMarkdown, filterFields, formatFieldsMarkdown } from "./helpers.js";

import { repositoryTools, repositoryHandlers } from "./tools/repositories.js";
import { branchTools, branchHandlers } from "./tools/branches.js";
import { memberTools, memberHandlers } from "./tools/members.js";
import { variableTools, variableHandlers } from "./tools/variables.js";
import { issueTools, issueHandlers } from "./tools/issues.js";
import { milestoneTools, milestoneHandlers } from "./tools/milestones.js";
import { pipelineTools, pipelineHandlers } from "./tools/pipelines.js";
import { releaseTools, releaseHandlers } from "./tools/releases.js";
import { mergeRequestTools, mergeRequestHandlers } from "./tools/merge-requests.js";
import { wikiTools, wikiHandlers } from "./tools/wikis.js";
import { snippetTools, snippetHandlers } from "./tools/snippets.js";
import { userTools, userHandlers } from "./tools/user.js";
import { commitTools, commitHandlers } from "./tools/commits.js";
import { enterpriseTools, enterpriseHandlers } from "./tools/enterprise.js";

export const DOMAIN_MODULES = {
  repositories: { tools: repositoryTools, handlers: repositoryHandlers },
  branches: { tools: branchTools, handlers: branchHandlers },
  commits: { tools: commitTools, handlers: commitHandlers },
  members: { tools: memberTools, handlers: memberHandlers },
  variables: { tools: variableTools, handlers: variableHandlers },
  issues: { tools: issueTools, handlers: issueHandlers },
  milestones: { tools: milestoneTools, handlers: milestoneHandlers },
  pipelines: { tools: pipelineTools, handlers: pipelineHandlers },
  releases: { tools: releaseTools, handlers: releaseHandlers },
  "merge-requests": { tools: mergeRequestTools, handlers: mergeRequestHandlers },
  wikis: { tools: wikiTools, handlers: wikiHandlers },
  snippets: { tools: snippetTools, handlers: snippetHandlers },
  user: { tools: userTools, handlers: userHandlers },
  enterprise: { tools: enterpriseTools, handlers: enterpriseHandlers },
};

export const DOMAIN_ALIASES = {
  mr: "merge-requests",
  merge_requests: "merge-requests",
  repos: "repositories",
  ci: "pipelines",
  runners: "enterprise",
  mirrors: "enterprise",
  webhooks: "enterprise",
  system: "enterprise",
  health: "enterprise",
  diagnostics: "enterprise",
  protected_branches: "branches",
  groups: "user",
  group: "user",
};

export const ACTION_ALIASES = {
  // Issues & Notes
  search_issues: "list_issues",
  get_issue_comments: "list_issue_notes",
  list_issue_comments: "list_issue_notes",
  get_issue_comment: "list_issue_notes",
  add_issue_comment: "create_issue_note",
  create_issue_comment: "create_issue_note",

  // Merge Requests
  search_merge_requests: "list_merge_requests",
  search_mrs: "list_merge_requests",
  list_mr: "list_merge_requests",
  list_mrs: "list_merge_requests",
  get_mr: "get_merge_request",
  create_mr: "create_merge_request",
  get_mr_changes: "get_merge_request_changes",
  get_mr_diff: "get_merge_request_changes",
  get_merge_request_diff: "get_merge_request_changes",

  // Repositories & Projects
  create_project: "create_repository",
  list_projects: "search_repositories",
  search_projects: "search_repositories",

  // Pipelines & CI
  run_pipeline: "create_pipeline",
  trigger_pipeline: "create_pipeline",
  get_pipeline_jobs: "list_pipeline_jobs",
  get_job_logs: "get_job_trace",
  get_job_log: "get_job_trace",
  get_trace: "get_job_trace",

  // Mirrors
  sync_push_mirror: "trigger_push_mirror_sync",
  sync_mirror: "trigger_push_mirror_sync",
};

export const FAST_PATH_ACTIONS = [
  { action: "list_issues", domain: "issues", summary: "Query & filter project issues (state, labels, milestone, per_page, fields)" },
  { action: "get_issue", domain: "issues", summary: "Inspect single issue details & description (project_id, issue_iid, fields)" },
  { action: "create_issue", domain: "issues", summary: "Open new issue with title, description, labels, milestone" },
  { action: "create_issue_note", domain: "issues", summary: "Post review comment / note / progress update to issue" },
  { action: "list_merge_requests", domain: "merge-requests", summary: "List merge requests with state, author, reviewer, fields" },
  { action: "get_merge_request", domain: "merge-requests", summary: "Inspect single MR status, mergeability, approval state" },
  { action: "get_merge_request_changes", domain: "merge-requests", summary: "Inspect MR code diffs with smart lockfile collapsing" },
  { action: "create_merge_request", domain: "merge-requests", summary: "Create new MR from source to target branch" },
  { action: "list_pipelines", domain: "pipelines", summary: "List CI/CD pipelines by ref or status (running, success, failed)" },
  { action: "list_pipeline_jobs", domain: "pipelines", summary: "List jobs in pipeline to identify failing build/test step" },
  { action: "get_job_trace", domain: "pipelines", summary: "Extract failure logs & stack traces with smart tailing" },
  { action: "create_pipeline", domain: "pipelines", summary: "Trigger a new pipeline on branch/tag with custom variables" },
  { action: "create_commit", domain: "repositories", summary: "Atomic multi-file commit on remote branch without local git clone" },
  { action: "search_repositories", domain: "repositories", summary: "Search projects by name, path, or group namespace" },
  { action: "create_repository", domain: "repositories", summary: "Create new project with optional import_url & mirror sync" },
  { action: "trigger_push_mirror_sync", domain: "enterprise", summary: "Force immediate remote push mirror sync" },
];

// Build flattened catalog map
export const ACTION_CATALOG = new Map();
const CATALOG = ACTION_CATALOG;

for (const [domain, module] of Object.entries(DOMAIN_MODULES)) {
  for (const tool of module.tools) {
    const handler = module.handlers[tool.name];
    CATALOG.set(tool.name, {
      name: tool.name,
      domain,
      title:
        tool.title ||
        tool.name
          .split("_")
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
          .join(" "),
      description: tool.description,
      inputSchema: tool.inputSchema,
      mutating: Boolean(tool.mutating),
      annotations: {
        readOnlyHint: !tool.mutating,
        destructiveHint: tool.name.startsWith("delete_") || tool.name.startsWith("remove_"),
        idempotentHint: !tool.mutating,
        openWorldHint: false,
        ...(tool.annotations || {}),
      },
      handler,
    });
  }
}

// Extract lightweight parameter summary from JSON schema for LLM discovery
function summarizeSchemaParameters(schema) {
  if (!schema || !schema.properties) {
    return { type: "object", properties: {}, required: [] };
  }
  const requiredList = Array.isArray(schema.required) ? schema.required : [];
  const props = {};
  for (const [key, prop] of Object.entries(schema.properties)) {
    props[key] = {
      type: prop.type || (prop.enum ? `enum(${prop.enum.join("|")})` : "any"),
      description: prop.description || "",
      required: requiredList.includes(key),
      ...(prop.default !== undefined ? { default: prop.default } : {}),
    };
  }
  return {
    type: "object",
    properties: props,
    required: requiredList,
  };
}

function formatCompactParameters(parameters) {
  const props = parameters?.properties || {};
  const keys = Object.keys(props);
  if (keys.length === 0) return "-";
  const reqSet = new Set(parameters?.required || []);
  const sorted = [
    ...keys.filter((k) => reqSet.has(k)),
    ...keys.filter((k) => !reqSet.has(k)),
  ];
  return sorted.map((k) => (reqSet.has(k) ? `\`${k}*\`` : `\`${k}?\``)).join(", ");
}

function formatActionsAsMarkdown(result) {
  if (result.message) {
    let md = `## GitLab Action Catalog\n\n${result.message}\n\n`;
    if (result.fast_path_actions && Array.isArray(result.fast_path_actions)) {
      md += `### Fast-Path Daily Driver Actions (Invoke directly via gitlab_execute_action)\n\n`;
      md += `| Action | Domain | Summary |\n| :--- | :--- | :--- |\n`;
      for (const f of result.fast_path_actions) {
        md += `| \`${f.action}\` | ${f.domain} | ${f.summary} |\n`;
      }
      md += `\n`;
    }
    md += `### Available Domains\n\n`;
    for (const [d, count] of Object.entries(result.available_domains || {})) {
      md += `- **${d}**: ${count} actions\n`;
    }
    return md;
  }

  let md = `### GitLab Actions (${result.total_matches} total matches, page ${result.page}/${Math.ceil(result.total_matches / result.per_page) || 1})\n\n`;
  md += `| Action | Domain | Mutating | Parameters (\`*\` = required) | Description |\n`;
  md += `| :--- | :--- | :--- | :--- | :--- |\n`;
  for (const a of result.actions) {
    const mut = a.mutating ? "Yes" : "No";
    const paramsSig = formatCompactParameters(a.parameters);
    const desc = (a.description || "").replace(/\|/g, "\\|").replace(/\n/g, " ");
    md += `| \`${a.action}\` | ${a.domain} | ${mut} | ${paramsSig} | ${desc} |\n`;
  }
  return md;
}

/**
 * Search and discover GitLab actions on-demand
 */
export function findActions({ query, domain, page = 1, per_page = 15, format = "markdown" }) {
  let entries = Array.from(CATALOG.values());

  // Filter by read-only mode if active
  if (isReadOnly()) {
    entries = entries.filter((e) => !e.mutating);
  }

  // Filter by domain
  if (domain && domain.trim() !== "") {
    const normDomain = domain.trim().toLowerCase();
    const resolvedDomain = DOMAIN_ALIASES[normDomain] || normDomain;
    entries = entries.filter((e) => e.domain === resolvedDomain);
  }

  // If no filters were provided, return catalog domain breakdown
  if (!query && !domain) {
    const domainCounts = {};
    for (const a of entries) {
      domainCounts[a.domain] = (domainCounts[a.domain] || 0) + 1;
    }
    const overview = {
      message: `GitLab Action Catalog contains ${entries.length} actions across ${Object.keys(domainCounts).length} domains. Query by domain or search keyword to retrieve parameter schemas.`,
      available_domains: domainCounts,
      daily_driver_eager_tools: [
        "get_file_contents (project_id, file_path, [ref])",
        "get_project (project_id, [statistics])",
        "get_commit (project_id, sha, [file_path], [max_diff_lines])",
        "get_job_trace (project_id, [job_id], [pipeline_id], [tail_lines], [smart_failure])",
      ],
      fast_path_actions: FAST_PATH_ACTIONS,
      usage_hint: "Call gitlab_find_actions(query: 'merge request') or gitlab_find_actions(domain: 'pipelines') to inspect parameter signatures.",
    };
    return format === "markdown" ? formatActionsAsMarkdown(overview) : overview;
  }

  // Filter / rank by query
  if (query && query.trim() !== "") {
    const q = query.trim().toLowerCase();
    const aliasTarget = ACTION_ALIASES[q];
    const scored = entries
      .map((entry) => {
        let score = 0;
        const name = entry.name.toLowerCase();
        const title = entry.title.toLowerCase();
        const desc = entry.description.toLowerCase();

        if (aliasTarget && name === aliasTarget) score += 150;
        if (name === q) score += 100;
        else if (name.startsWith(q)) score += 50;
        else if (name.includes(q)) score += 30;

        if (title.includes(q)) score += 20;
        if (desc.includes(q)) score += 10;
        if (entry.domain.includes(q)) score += 15;

        // Check parameter names
        if (entry.inputSchema && entry.inputSchema.properties) {
          for (const propName of Object.keys(entry.inputSchema.properties)) {
            if (propName.toLowerCase().includes(q)) {
              score += 5;
            }
          }
        }

        return { entry, score };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((item) => item.entry);

    entries = scored;
  }

  const total = entries.length;
  const startIndex = (page - 1) * per_page;
  const paginated = entries.slice(startIndex, startIndex + per_page);

  const result = {
    total_matches: total,
    page,
    per_page,
    has_more: startIndex + per_page < total,
    available_domains: Object.keys(DOMAIN_MODULES),
    actions: paginated.map((e) => ({
      action: e.name,
      domain: e.domain,
      title: e.title,
      description: e.description,
      mutating: e.mutating,
      parameters: summarizeSchemaParameters(e.inputSchema),
    })),
  };

  return format === "markdown" ? formatActionsAsMarkdown(result) : result;
}

/**
 * Execute an action from the catalog with input validation and projection
 */
export async function executeAction(actionName, params = {}, options = {}) {
  const resolvedAction = ACTION_ALIASES[actionName] || actionName;
  const entry = CATALOG.get(resolvedAction);
  if (!entry) {
    const available = Array.from(CATALOG.keys())
      .filter((k) => k.includes(actionName) || actionName.includes(k.split("_")[0]))
      .slice(0, 5);
    const suggestion = available.length > 0 ? ` Did you mean: ${available.join(", ")}?` : "";
    throw new Error(
      `Unknown GitLab action '${actionName}'.${suggestion} Call 'gitlab_find_actions' with a search query to discover available operations.`
    );
  }

  if (isReadOnly() && entry.mutating) {
    throw new Error(
      `GitLab MCP server is running in read-only mode (GITLAB_READ_ONLY=true). Action '${resolvedAction}' is a mutating operation and cannot be executed.`
    );
  }

  if (!entry.handler) {
    throw new Error(`Handler not implemented for action '${resolvedAction}'`);
  }

  try {
    const rawResult = await entry.handler(params || {});
    const projected = projectOutput(rawResult);
    let finalResult = projected !== undefined ? projected : rawResult;
    const requestedFields = params?.fields || options?.fields;
    const defaultFormat = process.env.MCP_OUTPUT_FORMAT === "json" ? "json" : "markdown";
    const requestedFormat = options.format || (params && params.format) || defaultFormat;

    if (Array.isArray(requestedFields) && requestedFields.length > 0) {
      finalResult = filterFields(finalResult, requestedFields);
      if (requestedFormat === "markdown") {
        return formatFieldsMarkdown(finalResult, requestedFields, actionName);
      }
    }

    if (requestedFormat === "markdown") {
      return jsonToMarkdown(finalResult, actionName);
    }
    return finalResult;
  } catch (error) {
    if (error instanceof z.ZodError) {
      const issues = error.issues || error.errors || [];
      throw new Error(
        `Invalid parameters for '${actionName}': ${issues.map((e) => `${e.path?.join(".") || "parameter"}: ${e.message}`).join(", ")}`
      );
    }
    throw error;
  }
}

/**
 * Returns the 4 designated Eager Daily Driver tools
 */
export function getEagerTools() {
  const eagerNames = ["get_file_contents", "get_project", "get_commit", "get_job_trace"];
  return eagerNames
    .map((name) => CATALOG.get(name))
    .filter(Boolean)
    .map((entry) => ({
      name: entry.name,
      title: entry.title,
      description: entry.description,
      inputSchema: entry.inputSchema,
      annotations: entry.annotations,
      mutating: entry.mutating,
    }));
}

/**
 * Returns all tools across all domains (for full dump / legacy mode)
 */
export function getAllTools() {
  const available = isReadOnly()
    ? Array.from(CATALOG.values()).filter((t) => !t.mutating)
    : Array.from(CATALOG.values());

  return available.map((entry) => ({
    name: entry.name,
    title: entry.title,
    description: entry.description,
    inputSchema: entry.inputSchema,
    annotations: entry.annotations,
    mutating: entry.mutating,
  }));
}

export function getCatalogEntry(name) {
  return CATALOG.get(name);
}

export function getCatalogSize() {
  return CATALOG.size;
}
