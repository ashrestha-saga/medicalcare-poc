-- AlterTable
ALTER TABLE `ChecklistItemReadiness` ADD COLUMN `documentBlobId` VARCHAR(191) NULL,
    ADD COLUMN `documentFileName` VARCHAR(191) NULL;

-- CreateIndex
CREATE INDEX `ChecklistItemReadiness_documentBlobId_idx` ON `ChecklistItemReadiness`(`documentBlobId`);

-- AddForeignKey
ALTER TABLE `ChecklistItemReadiness` ADD CONSTRAINT `ChecklistItemReadiness_documentBlobId_fkey` FOREIGN KEY (`documentBlobId`) REFERENCES `AttachmentBlob`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
