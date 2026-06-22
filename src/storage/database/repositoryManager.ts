import { eq, desc, SQL } from "drizzle-orm";
import { getDb } from "./db";
import {
  repositories,
  insertRepositorySchema,
  updateRepositorySchema,
} from "./shared/schema";
import type { Repository, InsertRepository, UpdateRepository } from "./shared/schema";

export class RepositoryManager {
  async createRepository(data: InsertRepository): Promise<Repository> {
    const db = await getDb();
    const validated = insertRepositorySchema.parse(data);
    const [repository] = await db
      .insert(repositories)
      .values(validated)
      .returning();
    return repository;
  }

  async getRepositories(
    options: { skip?: number; limit?: number; onlyActive?: boolean } = {}
  ): Promise<Repository[]> {
    const { skip = 0, limit = 100, onlyActive = false } = options;
    const db = await getDb();

    if (onlyActive) {
      return db
        .select()
        .from(repositories)
        .where(eq(repositories.isActive, true))
        .orderBy(desc(repositories.createdAt))
        .limit(limit)
        .offset(skip);
    }

    return db
      .select()
      .from(repositories)
      .orderBy(desc(repositories.createdAt))
      .limit(limit)
      .offset(skip);
  }

  async getRepositoryById(id: string): Promise<Repository | null> {
    const db = await getDb();
    const [repository] = await db
      .select()
      .from(repositories)
      .where(eq(repositories.id, id));
    return repository || null;
  }

  async getRepositoryByUrl(url: string): Promise<Repository | null> {
    const db = await getDb();
    const [repository] = await db
      .select()
      .from(repositories)
      .where(eq(repositories.url, url));
    return repository || null;
  }

  async updateRepository(
    id: string,
    data: UpdateRepository
  ): Promise<Repository | null> {
    const db = await getDb();
    const validated = updateRepositorySchema.parse(data);
    const [repository] = await db
      .update(repositories)
      .set({ ...validated, updatedAt: new Date() })
      .where(eq(repositories.id, id))
      .returning();
    return repository || null;
  }

  async deleteRepository(id: string): Promise<boolean> {
    const db = await getDb();
    const deleted = await db.delete(repositories).where(eq(repositories.id, id)).returning();
    return deleted.length > 0;
  }

  async getRepositoryOptions(): Promise<{ id: string; name: string; owner: string; url: string }[]> {
    const db = await getDb();
    return db
      .select({
        id: repositories.id,
        name: repositories.name,
        owner: repositories.owner,
        url: repositories.url,
      })
      .from(repositories)
      .where(eq(repositories.isActive, true))
      .orderBy(repositories.name);
  }
}

export const repositoryManager = new RepositoryManager();