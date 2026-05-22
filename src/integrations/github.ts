// ============================================================
// github.ts — GitHub API integration for repository analysis
// ============================================================

import * as fs from "node:fs";
import * as path from "node:path";
import { GitHubRepoInfo, Repository, RAGConfig } from "../models.js";

interface GitHubFile {
  path: string;
  type: "file" | "dir";
  content?: string;
  size: number;
  sha: string;
}

export class GitHubIntegration {
  private config: RAGConfig;
  private token: string;

  constructor(config: RAGConfig) {
    this.config = config;
    this.token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";
  }

  /** Parse a GitHub URL into owner/repo info */
  parseRepoUrl(url: string): GitHubRepoInfo | null {
    // Support formats:
    // https://github.com/owner/repo
    // git@github.com:owner/repo.git
    // owner/repo

    let match = url.match(/github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?$/);
    if (match) {
      return {
        owner: match[1],
        repo: match[2].replace(/\.git$/, ""),
        branch: "main",
        cloneUrl: `https://github.com/${match[1]}/${match[2].replace(/\.git$/, "")}.git`,
        defaultBranch: "main",
        description: "",
        topics: [],
        language: "",
        stars: 0,
      };
    }

    // owner/repo format
    match = url.match(/^([\w.-]+)\/([\w.-]+)$/);
    if (match) {
      return {
        owner: match[1],
        repo: match[2],
        branch: "main",
        cloneUrl: `https://github.com/${match[1]}/${match[2]}.git`,
        defaultBranch: "main",
        description: "",
        topics: [],
        language: "",
        stars: 0,
      };
    }

    return null;
  }

  /** Fetch repository metadata from GitHub API */
  async getRepoInfo(owner: string, repo: string): Promise<GitHubRepoInfo | null> {
    try {
      const url = `https://api.github.com/repos/${owner}/${repo}`;
      const headers: Record<string, string> = {
        Accept: "application/vnd.github.v3+json",
        "User-Agent": "code-rag",
      };

      if (this.token) {
        headers["Authorization"] = `Bearer ${this.token}`;
      }

      const response = await fetch(url, { headers });
      if (!response.ok) {
        console.error(`[github] API error: ${response.status} ${response.statusText}`);
        return null;
      }

      const data = (await response.json()) as Record<string, unknown>;

      return {
        owner,
        repo,
        branch: (data.default_branch as string) || "main",
        cloneUrl: (data.clone_url as string) || `https://github.com/${owner}/${repo}.git`,
        defaultBranch: (data.default_branch as string) || "main",
        description: (data.description as string) || "",
        topics: (data.topics as string[]) || [],
        language: (data.language as string) || "",
        stars: (data.stargazers_count as number) || 0,
      };
    } catch (err) {
      console.error(`[github] Failed to fetch repo info:`, err);
      return null;
    }
  }

  /** Check if a local directory is a git repository */
  isGitRepo(localPath: string): boolean {
    return fs.existsSync(path.join(localPath, ".git"));
  }

  /** Clone or pull a repository */
  async syncRepo(repoInfo: GitHubRepoInfo, targetDir: string): Promise<string> {
    if (fs.existsSync(targetDir) && this.isGitRepo(targetDir)) {
      // Pull latest
      console.log(`[github] Pulling latest for ${repoInfo.owner}/${repoInfo.repo}...`);
      const { execSync } = await import("node:child_process");
      try {
        execSync(`git pull origin ${repoInfo.defaultBranch}`, {
          cwd: targetDir,
          stdio: "pipe",
        });
        console.log(`[github] Pull completed`);
      } catch (err) {
        console.warn(`[github] Pull failed, using existing clone`);
      }
    } else {
      // Clone
      console.log(`[github] Cloning ${repoInfo.owner}/${repoInfo.repo}...`);
      const { execSync } = await import("node:child_process");
      try {
        // Ensure parent directory exists
        const parentDir = path.dirname(targetDir);
        if (!fs.existsSync(parentDir)) {
          fs.mkdirSync(parentDir, { recursive: true });
        }

        execSync(
          `git clone ${repoInfo.cloneUrl} "${targetDir}" --depth 1`,
          { stdio: "pipe", timeout: 120000 }
        );
        console.log(`[github] Clone completed`);
      } catch (err) {
        throw new Error(`Failed to clone repository: ${err}`);
      }
    }

    return targetDir;
  }

  /** Fetch repository file tree from GitHub API (without cloning) */
  async fetchFileTree(owner: string, repo: string, branch: string = "main"): Promise<GitHubFile[]> {
    try {
      const url = `https://api.github.com/repos/${owner}/${repo}/git/trees/${branch}?recursive=1`;
      const headers: Record<string, string> = {
        Accept: "application/vnd.github.v3+json",
        "User-Agent": "code-rag",
      };

      if (this.token) {
        headers["Authorization"] = `Bearer ${this.token}`;
      }

      const response = await fetch(url, { headers });
      if (!response.ok) {
        console.error(`[github] Tree API error: ${response.status}`);
        return [];
      }

      const data = await response.json();

      const jsonData = data as { tree?: Array<{ path: string; type: string; size: number; sha: string }> };
      return (jsonData.tree || [])
        .filter((item) => item.type === "blob")
        .map((item) => ({
          path: item.path,
          type: "file" as const,
          size: item.size,
          sha: item.sha,
        }));
    } catch (err) {
      console.error(`[github] Failed to fetch file tree:`, err);
      return [];
    }
  }

  /** Fetch a single file content from GitHub API */
  async fetchFileContent(owner: string, repo: string, filePath: string, branch: string = "main"): Promise<string | null> {
    try {
      const url = `https://api.github.com/repos/${owner}/${repo}/contents/${filePath}?ref=${branch}`;
      const headers: Record<string, string> = {
        Accept: "application/vnd.github.v3+json",
        "User-Agent": "code-rag",
      };

      if (this.token) {
        headers["Authorization"] = `Bearer ${this.token}`;
      }

      const response = await fetch(url, { headers });
      if (!response.ok) return null;

      const data = (await response.json()) as Record<string, unknown>;

      if (data.encoding === "base64" && data.content) {
        return Buffer.from(data.content as string, "base64").toString("utf-8");
      }

      return null;
    } catch {
      return null;
    }
  }

  /** Analyze repository languages */
  async getRepoLanguages(owner: string, repo: string): Promise<Record<string, number>> {
    try {
      const url = `https://api.github.com/repos/${owner}/${repo}/languages`;
      const headers: Record<string, string> = {
        Accept: "application/vnd.github.v3+json",
        "User-Agent": "code-rag",
      };

      if (this.token) {
        headers["Authorization"] = `Bearer ${this.token}`;
      }

      const response = await fetch(url, { headers });
      if (!response.ok) return {};

      const data = (await response.json()) as Record<string, unknown>;
      return data as Record<string, number>;
    } catch {
      return {};
    }
  }

  /** Check rate limit */
  async checkRateLimit(): Promise<{ remaining: number; limit: number; reset: Date }> {
    try {
      const headers: Record<string, string> = {
        Accept: "application/vnd.github.v3+json",
        "User-Agent": "code-rag",
      };

      if (this.token) {
        headers["Authorization"] = `Bearer ${this.token}`;
      }

      const response = await fetch("https://api.github.com/rate_limit", { headers });
      const data = (await response.json()) as Record<string, unknown>;
      const rate = data.rate as { remaining: number; limit: number; reset: number };

      return {
        remaining: rate.remaining,
        limit: rate.limit,
        reset: new Date(rate.reset * 1000),
      };
    } catch {
      return { remaining: 0, limit: 60, reset: new Date() };
    }
  }

  /** List branches for a repo */
  async listBranches(owner: string, repo: string): Promise<string[]> {
    try {
      const url = `https://api.github.com/repos/${owner}/${repo}/branches`;
      const headers: Record<string, string> = {
        Accept: "application/vnd.github.v3+json",
        "User-Agent": "code-rag",
      };

      if (this.token) {
        headers["Authorization"] = `Bearer ${this.token}`;
      }

      const response = await fetch(url, { headers });
      if (!response.ok) return [];

      const data = await response.json() as Array<{ name: string }>;
      return data.map((b) => b.name);
    } catch {
      return [];
    }
  }
}
