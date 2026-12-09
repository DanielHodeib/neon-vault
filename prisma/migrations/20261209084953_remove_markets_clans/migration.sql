/*
  Warnings:

  - You are about to drop the `Clan` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `ClanClaim` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `ClanRequest` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `Market` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `MarketBet` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the column `clanId` on the `User` table. All the data in the column will be lost.
  - You are about to drop the column `clanTag` on the `User` table. All the data in the column will be lost.

*/
-- DropIndex
DROP INDEX "Clan_tag_key";

-- DropIndex
DROP INDEX "Clan_name_key";

-- DropIndex
DROP INDEX "Market_status_createdAt_idx";

-- DropIndex
DROP INDEX "MarketBet_userId_idx";

-- DropIndex
DROP INDEX "MarketBet_marketId_idx";

-- DropTable
PRAGMA foreign_keys=off;
DROP TABLE "Clan";
PRAGMA foreign_keys=on;

-- DropTable
PRAGMA foreign_keys=off;
DROP TABLE "ClanClaim";
PRAGMA foreign_keys=on;

-- DropTable
PRAGMA foreign_keys=off;
DROP TABLE "ClanRequest";
PRAGMA foreign_keys=on;

-- DropTable
PRAGMA foreign_keys=off;
DROP TABLE "Market";
PRAGMA foreign_keys=on;

-- DropTable
PRAGMA foreign_keys=off;
DROP TABLE "MarketBet";
PRAGMA foreign_keys=on;

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "username" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'USER',
    "balance" BIGINT NOT NULL DEFAULT 10000,
    "xp" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "bannedUntil" DATETIME,
    "banReason" TEXT,
    "mutedUntil" DATETIME,
    "avatarUrl" TEXT,
    "bannerUrl" TEXT,
    "bio" TEXT NOT NULL DEFAULT '',
    "chatColor" TEXT,
    "rankTag" TEXT NOT NULL DEFAULT 'BRONZE',
    "soundEnabled" BOOLEAN NOT NULL DEFAULT true,
    "theme" TEXT NOT NULL DEFAULT 'neon',
    "publicProfile" BOOLEAN NOT NULL DEFAULT true,
    "showBalance" BOOLEAN NOT NULL DEFAULT false,
    "showHistory" BOOLEAN NOT NULL DEFAULT false,
    "dailyLimit" BIGINT,
    "dailyLimitNext" BIGINT,
    "dailyLimitNextAt" DATETIME,
    "frame" TEXT,
    "title" TEXT,
    "nameEffect" TEXT,
    "bubble" TEXT,
    "aura" TEXT,
    "showcase" TEXT,
    "accent" TEXT
);
INSERT INTO "new_User" ("accent", "aura", "avatarUrl", "balance", "banReason", "bannedUntil", "bannerUrl", "bio", "bubble", "chatColor", "createdAt", "dailyLimit", "dailyLimitNext", "dailyLimitNextAt", "frame", "id", "mutedUntil", "nameEffect", "passwordHash", "publicProfile", "rankTag", "role", "showBalance", "showHistory", "showcase", "soundEnabled", "theme", "title", "username", "xp") SELECT "accent", "aura", "avatarUrl", "balance", "banReason", "bannedUntil", "bannerUrl", "bio", "bubble", "chatColor", "createdAt", "dailyLimit", "dailyLimitNext", "dailyLimitNextAt", "frame", "id", "mutedUntil", "nameEffect", "passwordHash", "publicProfile", "rankTag", "role", "showBalance", "showHistory", "showcase", "soundEnabled", "theme", "title", "username", "xp" FROM "User";
DROP TABLE "User";
ALTER TABLE "new_User" RENAME TO "User";
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- Clan chat history of the removed clans.
DELETE FROM "ChatLog" WHERE "channel" LIKE 'clan:%';
