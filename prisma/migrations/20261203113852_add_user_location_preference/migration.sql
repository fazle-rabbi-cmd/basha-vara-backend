-- CreateTable
CREATE TABLE "user_location_preferences" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "city" TEXT,
    "district" TEXT,
    "preferredAreas" TEXT,
    "locationEnabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_location_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_location_preferences_userId_key" ON "user_location_preferences"("userId");

-- AddForeignKey
ALTER TABLE "user_location_preferences" ADD CONSTRAINT "user_location_preferences_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
