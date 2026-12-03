-- AlterTable
ALTER TABLE `category` MODIFY `emoji` VARCHAR(8) NOT NULL DEFAULT '🍽️';

-- AlterTable
ALTER TABLE `product` MODIFY `emoji` VARCHAR(8) NOT NULL DEFAULT '🍽️';

-- AlterTable
ALTER TABLE `sitesetting` ADD COLUMN `floorDepth` DOUBLE NOT NULL DEFAULT 10,
    ADD COLUMN `floorInteriorW` DOUBLE NOT NULL DEFAULT 10.4,
    ADD COLUMN `floorTerraceW` DOUBLE NOT NULL DEFAULT 5.6;
