-- CreateTable
CREATE TABLE "WorkspaceSetting" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "escalationMinutes" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkspaceSetting_pkey" PRIMARY KEY ("id")
);
