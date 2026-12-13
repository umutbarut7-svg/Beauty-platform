-- Keep existing operation types and permit the confirmed web import receipt.
ALTER TABLE "InventoryOperation"
    DROP CONSTRAINT "InventoryOperation_type_check",
    ADD CONSTRAINT "InventoryOperation_type_check"
        CHECK ("type" IN ('IMPORT', 'MOVEMENT', 'CONFIRMED_IMPORT'));
