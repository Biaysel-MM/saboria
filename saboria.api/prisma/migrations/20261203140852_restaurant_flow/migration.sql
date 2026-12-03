-- AlterTable
ALTER TABLE `category` MODIFY `emoji` VARCHAR(8) NOT NULL DEFAULT '🍽️';

-- AlterTable
ALTER TABLE `product` ADD COLUMN `isAvailable` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `station` VARCHAR(20) NOT NULL DEFAULT 'cocina',
    MODIFY `emoji` VARCHAR(8) NOT NULL DEFAULT '🍽️';

-- AlterTable
ALTER TABLE `sitesetting` ADD COLUMN `brandColor` VARCHAR(9) NOT NULL DEFAULT '#e8467c',
    ADD COLUMN `businessName` VARCHAR(80) NOT NULL DEFAULT 'Saboria',
    ADD COLUMN `logoUrl` VARCHAR(500) NULL,
    ADD COLUMN `loyaltyEnabled` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `loyaltyGoal` INTEGER NOT NULL DEFAULT 10,
    ADD COLUMN `loyaltyReward` VARCHAR(120) NOT NULL DEFAULT 'Un café gratis',
    ADD COLUMN `orderApproval` VARCHAR(10) NOT NULL DEFAULT 'special',
    ADD COLUMN `serviceChargePct` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `showcaseImageUrl` VARCHAR(500) NULL,
    ADD COLUMN `showcaseNote` VARCHAR(160) NULL,
    ADD COLUMN `showcaseUpdatedAt` DATETIME(3) NULL,
    ADD COLUMN `tipOptions` VARCHAR(40) NOT NULL DEFAULT '0,10,15,20',
    ADD COLUMN `whatsapp` VARCHAR(30) NULL;

-- CreateTable
CREATE TABLE `DiningTable` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `number` INTEGER NOT NULL,
    `label` VARCHAR(40) NULL,
    `seats` INTEGER NOT NULL DEFAULT 4,
    `shape` VARCHAR(10) NOT NULL DEFAULT 'square',
    `zone` VARCHAR(40) NOT NULL DEFAULT 'Interior',
    `posX` DOUBLE NOT NULL DEFAULT 10,
    `posY` DOUBLE NOT NULL DEFAULT 10,
    `qrToken` VARCHAR(40) NOT NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `waiterId` INTEGER NULL,

    UNIQUE INDEX `DiningTable_number_key`(`number`),
    UNIQUE INDEX `DiningTable_qrToken_key`(`qrToken`),
    INDEX `DiningTable_waiterId_idx`(`waiterId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `TableSession` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `tableId` INTEGER NOT NULL,
    `status` VARCHAR(10) NOT NULL DEFAULT 'open',
    `confirmed` BOOLEAN NOT NULL DEFAULT false,
    `guests` INTEGER NULL,
    `tipPct` INTEGER NOT NULL DEFAULT 0,
    `waiterCalledAt` DATETIME(3) NULL,
    `billRequestedAt` DATETIME(3) NULL,
    `openedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `closedAt` DATETIME(3) NULL,

    INDEX `TableSession_tableId_status_idx`(`tableId`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Order` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `channel` VARCHAR(10) NOT NULL DEFAULT 'mesa',
    `status` VARCHAR(12) NOT NULL DEFAULT 'recibido',
    `note` VARCHAR(300) NULL,
    `cancelReason` VARCHAR(200) NULL,
    `sessionId` INTEGER NULL,
    `pickupNumber` INTEGER NULL,
    `customerName` VARCHAR(60) NULL,
    `paidAt` DATETIME(3) NULL,
    `payMethod` VARCHAR(15) NULL,
    `userId` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `acceptedAt` DATETIME(3) NULL,
    `readyAt` DATETIME(3) NULL,
    `deliveredAt` DATETIME(3) NULL,

    INDEX `Order_sessionId_idx`(`sessionId`),
    INDEX `Order_status_idx`(`status`),
    INDEX `Order_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `OrderItem` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `orderId` INTEGER NOT NULL,
    `productId` INTEGER NULL,
    `name` VARCHAR(120) NOT NULL,
    `unitPrice` INTEGER NOT NULL,
    `qty` INTEGER NOT NULL DEFAULT 1,
    `note` VARCHAR(200) NULL,
    `station` VARCHAR(20) NOT NULL DEFAULT 'cocina',
    `diner` VARCHAR(40) NULL,

    INDEX `OrderItem_orderId_idx`(`orderId`),
    INDEX `OrderItem_productId_idx`(`productId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `BillSplit` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `sessionId` INTEGER NOT NULL,
    `label` VARCHAR(40) NOT NULL,
    `itemsJson` TEXT NOT NULL,
    `subtotal` INTEGER NOT NULL,
    `service` INTEGER NOT NULL DEFAULT 0,
    `tip` INTEGER NOT NULL DEFAULT 0,
    `total` INTEGER NOT NULL,
    `status` VARCHAR(10) NOT NULL DEFAULT 'pendiente',
    `payMethod` VARCHAR(15) NULL,
    `paidAt` DATETIME(3) NULL,
    `shareToken` VARCHAR(40) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `BillSplit_shareToken_key`(`shareToken`),
    INDEX `BillSplit_sessionId_idx`(`sessionId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `LoyaltyStamp` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `userId` INTEGER NOT NULL,
    `orderId` INTEGER NULL,
    `redeemed` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `LoyaltyStamp_orderId_key`(`orderId`),
    INDEX `LoyaltyStamp_userId_redeemed_idx`(`userId`, `redeemed`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Coupon` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `userId` INTEGER NOT NULL,
    `code` VARCHAR(20) NOT NULL,
    `title` VARCHAR(120) NOT NULL,
    `description` VARCHAR(300) NULL,
    `source` VARCHAR(10) NOT NULL DEFAULT 'manual',
    `status` VARCHAR(10) NOT NULL DEFAULT 'activo',
    `expiresAt` DATETIME(3) NULL,
    `usedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `Coupon_code_key`(`code`),
    INDEX `Coupon_userId_status_idx`(`userId`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `DiningTable` ADD CONSTRAINT `DiningTable_waiterId_fkey` FOREIGN KEY (`waiterId`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `TableSession` ADD CONSTRAINT `TableSession_tableId_fkey` FOREIGN KEY (`tableId`) REFERENCES `DiningTable`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Order` ADD CONSTRAINT `Order_sessionId_fkey` FOREIGN KEY (`sessionId`) REFERENCES `TableSession`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Order` ADD CONSTRAINT `Order_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `OrderItem` ADD CONSTRAINT `OrderItem_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `Order`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `OrderItem` ADD CONSTRAINT `OrderItem_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `Product`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `BillSplit` ADD CONSTRAINT `BillSplit_sessionId_fkey` FOREIGN KEY (`sessionId`) REFERENCES `TableSession`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `LoyaltyStamp` ADD CONSTRAINT `LoyaltyStamp_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `LoyaltyStamp` ADD CONSTRAINT `LoyaltyStamp_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `Order`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Coupon` ADD CONSTRAINT `Coupon_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
