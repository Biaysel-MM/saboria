-- AlterTable
ALTER TABLE `category` MODIFY `emoji` VARCHAR(8) NOT NULL DEFAULT '🍽️';

-- AlterTable
ALTER TABLE `product` MODIFY `emoji` VARCHAR(8) NOT NULL DEFAULT '🍽️';

-- AlterTable
ALTER TABLE `review` ADD COLUMN `photoUrl` VARCHAR(500) NULL;
