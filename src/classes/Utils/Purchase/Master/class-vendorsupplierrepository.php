<?php
namespace Atte\Utils\Purchase\Master;

use Atte\DB\MsaDB;

class VendorSupplierRepository {
    private $MsaDB;

    public function __construct(MsaDB $MsaDB){
        $this->MsaDB = $MsaDB;
    }

    public function getById(int $id): ?VendorSupplier {
        $MsaDB = $this->MsaDB;
        $sql = "SELECT id,
                       vendor_id AS vendorId,
                       name,
                       job_title AS jobTitle,
                       phone,
                       email,
                       isActive,
                       comment
                FROM `list__vendor_supplier`
                WHERE id = ?";
        $stmt = $MsaDB->db->prepare($sql);
        $stmt->execute([$id]);
        $row = $stmt->fetch(\PDO::FETCH_ASSOC);
        return $row === false ? null : new VendorSupplier($row);
    }

    public function getByVendor(int $vendorId, bool $onlyActive = false): array {
        $MsaDB = $this->MsaDB;
        $where = $onlyActive ? "WHERE vendor_id = ? AND isActive = 1" : "WHERE vendor_id = ?";
        $sql = "SELECT id,
                       vendor_id AS vendorId,
                       name,
                       job_title AS jobTitle,
                       phone,
                       email,
                       isActive,
                       comment
                FROM `list__vendor_supplier`
                {$where}
                ORDER BY name ASC";
        $stmt = $MsaDB->db->prepare($sql);
        $stmt->execute([$vendorId]);
        $rows = $stmt->fetchAll(\PDO::FETCH_ASSOC);
        $result = [];
        foreach ($rows as $row) {
            $result[] = new VendorSupplier($row);
        }
        return $result;
    }

    /**
     * Nowa osoba kontaktowa dostawcy.
     *
     * `isActive` trafia do bazy â€” flaga statusu z formularza nie moĹĽe
     * byÄ‡ ignorowana (ta sama rodzina defektu co B10 po stronie
     * dostawcĂłw).
     *
     * @throws \InvalidArgumentException pusty identyfikator dostawcy albo pusta nazwa
     */
    public function create(int $vendorId, string $name, ?string $jobTitle = null, ?string $phone = null, ?string $email = null, ?string $comment = null, bool $isActive = true): int {
        $MsaDB = $this->MsaDB;
        if ($vendorId <= 0) {
            throw new \InvalidArgumentException("Identyfikator dostawcy musi byÄ‡ dodatni.");
        }
        $name = trim($name);
        if ($name === '') {
            throw new \InvalidArgumentException("Nazwa osoby kontaktowej jest wymagana.");
        }
        return $MsaDB->insert(
            'list__vendor_supplier',
            ['vendor_id', 'name', 'job_title', 'phone', 'email', 'isActive', 'comment'],
            [$vendorId, $name, $jobTitle, $phone, $email, $isActive ? 1 : 0, $comment]
        );
    }

    /**
     * Zapis osoby kontaktowej (bez zmiany statusu â€” status ma osobny
     * `toggleActive()`).
     *
     * Zwraca false, gdy osoba kontaktowa o podanym id nie istnieje â€”
     * `BaseDB::update()` zwraca `true` takĹĽe przy 0 zmienionych
     * wierszach (ta sama puĹ‚apka co B13).
     *
     * @throws \InvalidArgumentException pusta nazwa
     */
    public function update(int $id, string $name, ?string $jobTitle, ?string $phone, ?string $email, ?string $comment): bool {
        $MsaDB = $this->MsaDB;
        $name = trim($name);
        if ($name === '') {
            throw new \InvalidArgumentException("Nazwa osoby kontaktowej jest wymagana.");
        }
        // Rekord musi istnieÄ‡ â€” inaczej zapis zgĹ‚aszaĹ‚by sukces.
        if ($this->getById($id) === null) {
            return false;
        }
        return $MsaDB->update(
            'list__vendor_supplier',
            [
                'name' => $name,
                'job_title' => $jobTitle,
                'phone' => $phone,
                'email' => $email,
                'comment' => $comment,
            ],
            'id',
            $id
        );
    }

    public function toggleActive(int $id, bool $isActive): bool {
        $MsaDB = $this->MsaDB;
        return $MsaDB->update(
            'list__vendor_supplier',
            ['isActive' => $isActive ? 1 : 0],
            'id',
            $id
        );
    }
}
