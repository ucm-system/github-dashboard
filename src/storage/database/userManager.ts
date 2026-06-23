import { eq, like, desc, SQL, and, or } from "drizzle-orm";
import { getDb } from "./db";
import {
  users,
  insertUserSchema,
  updateUserSchema,
} from "./shared/schema";
import type { User, InsertUser, UpdateUser } from "./shared/schema";

export class UserManager {
  async createUser(data: InsertUser): Promise<User> {
    const db = await getDb();
    const validated = insertUserSchema.parse(data);
    const [user] = await db.insert(users).values(validated).returning();
    return user;
  }

  async getUsers(
    options: {
      skip?: number;
      limit?: number;
      search?: string;
    } = {}
  ): Promise<User[]> {
    const { skip = 0, limit = 100, search } = options;
    const db = await getDb();

    if (search) {
      return db
        .select()
        .from(users)
        .where(
          or(
            like(users.githubLogin, `%${search}%`),
            like(users.githubDisplayName, `%${search}%`)
          )
        )
        .orderBy(desc(users.createdAt))
        .limit(limit)
        .offset(skip);
    }

    return db
      .select()
      .from(users)
      .orderBy(desc(users.createdAt))
      .limit(limit)
      .offset(skip);
  }

  async getUserById(id: string): Promise<User | null> {
    const db = await getDb();
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user || null;
  }

  async getUserByGithubLogin(githubLogin: string): Promise<User | null> {
    const db = await getDb();
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.githubLogin, githubLogin));
    return user || null;
  }

  async updateUser(id: string, data: UpdateUser): Promise<User | null> {
    const db = await getDb();
    const validated = updateUserSchema.parse(data);
    const [user] = await db
      .update(users)
      .set({ ...validated, updatedAt: new Date() })
      .where(eq(users.id, id))
      .returning();
    return user || null;
  }

  async deleteUser(id: string): Promise<boolean> {
    const db = await getDb();
    const deleted = await db.delete(users).where(eq(users.id, id)).returning();
    return deleted.length > 0;
  }

  async upsertUser(githubLogin: string, data: Partial<InsertUser>): Promise<User> {
    const db = await getDb();
    const existing = await this.getUserByGithubLogin(githubLogin);

    if (existing) {
      // Only update fields that are explicitly provided (not undefined), so that
      // partial sync data (which omits realName) never clobbers user-edited
      // values such as realName.
      const validated = updateUserSchema.parse(data);
      const updates: Record<string, unknown> = { updatedAt: new Date() };
      for (const [key, value] of Object.entries(validated)) {
        if (value !== undefined) updates[key] = value;
      }
      const [user] = await db
        .update(users)
        .set(updates)
        .where(eq(users.id, existing.id))
        .returning();
      return user;
    } else {
      // Create new user
      const validated = insertUserSchema.parse({
        githubLogin,
        ...data,
      });
      const [user] = await db.insert(users).values(validated).returning();
      return user;
    }
  }

  async getUserOptions(): Promise<{ id: string; githubLogin: string; githubDisplayName: string | null }[]> {
    const db = await getDb();
    return db
      .select({
        id: users.id,
        githubLogin: users.githubLogin,
        githubDisplayName: users.githubDisplayName,
      })
      .from(users)
      .orderBy(users.githubLogin);
  }
}

export const userManager = new UserManager();