-- Keep search folding independent of the server's default Turkish/English collation.
CREATE FUNCTION orzell_discovery_key(text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$
  SELECT btrim(regexp_replace(
    lower(translate(normalize($1, NFC), 'IİıÇçĞğÖöŞşÜüÂâÎîÛû̇', 'iiiccggoossuuaaiiuu')),
    '[[:space:]  ]+', ' ', 'g'
  ))
$$;

ALTER TABLE "Business"
  ADD COLUMN "searchName" TEXT GENERATED ALWAYS AS (orzell_discovery_key("name")) STORED,
  ADD COLUMN "searchDescription" TEXT GENERATED ALWAYS AS (orzell_discovery_key("description")) STORED,
  ADD COLUMN "searchCity" TEXT GENERATED ALWAYS AS (orzell_discovery_key("city")) STORED,
  ADD COLUMN "searchDistrict" TEXT GENERATED ALWAYS AS (orzell_discovery_key("district")) STORED;
CREATE INDEX "Business_searchCity_idx" ON "Business"("searchCity");

ALTER TABLE "Location"
  ADD COLUMN "searchName" TEXT GENERATED ALWAYS AS (orzell_discovery_key("name")) STORED,
  ADD COLUMN "searchCity" TEXT GENERATED ALWAYS AS (orzell_discovery_key("city")) STORED,
  ADD COLUMN "searchDistrict" TEXT GENERATED ALWAYS AS (orzell_discovery_key("district")) STORED;
CREATE INDEX "Location_searchCity_idx" ON "Location"("searchCity");

ALTER TABLE "Service"
  ADD COLUMN "searchName" TEXT GENERATED ALWAYS AS (orzell_discovery_key("name")) STORED;

ALTER TABLE "Staff"
  ADD COLUMN "searchName" TEXT GENERATED ALWAYS AS (orzell_discovery_key("displayName")) STORED;

ALTER TABLE "ServiceCategory"
  ADD COLUMN "searchName" TEXT GENERATED ALWAYS AS (orzell_discovery_key("name")) STORED;
