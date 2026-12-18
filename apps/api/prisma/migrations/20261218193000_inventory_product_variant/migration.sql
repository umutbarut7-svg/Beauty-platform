-- Optional physical variant descriptors; legacy rows remain unchanged.
ALTER TABLE "CatalogProduct" ADD COLUMN "modelName" VARCHAR(80),
    ADD COLUMN "seriesName" VARCHAR(80),
    ADD COLUMN "lengthCm" VARCHAR(7);
ALTER TABLE "CatalogProduct" ADD CONSTRAINT "CatalogProduct_lengthCm_check"
CHECK ("lengthCm" IS NULL OR CASE
    WHEN "lengthCm" ~ '^[1-9][0-9]{0,2}(-[1-9][0-9]{0,2})?$' THEN
        split_part("lengthCm", '-', 1)::int <= 300 AND
        (CASE WHEN strpos("lengthCm", '-') = 0 THEN true ELSE
            split_part("lengthCm", '-', 2)::int BETWEEN split_part("lengthCm", '-', 1)::int AND 300 END)
    ELSE false END);
