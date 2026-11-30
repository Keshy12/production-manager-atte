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
     * `isActive` trafia do bazy — flaga statusu z formularza nie może
     * być ignorowana (ta sama rodzina defektu co B10 po stronie
     * dostawców).
     *
     * @throws \InvalidArgumentException pusty identyfikator dostawcy albo pusta nazwa
     */
    public function create(int $vendorId, string $name, ?string $jobTitle = null, ?string $phone = null, ?string $email = null, ?string $comment = null, bool $isActive = true): int {
        $MsaDB = $this->MsaDB;
        if ($vendorId <= 0) {
            throw new \InvalidArgumentException("Identyfikator dostawcy musi być dodatni.");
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
     * Zapis osoby kontaktowej.
     *
     * `$isActive` = null → statusu nie ruszamy (ktoś zmienia tylko dane,
     * a status ma osobny `toggleActive()`); 0/1 → status zapisujemy
     * razem z resztą pól, bo przełącznik statusu w formularzu musi
     * działać (wcześniej jego wybór był po cichu ignorowany).
     *
     * Zwraca false, gdy osoba kontaktowa o podanym id nie istnieje —
     * `BaseDB::update()` zwraca `true` także przy 0 zmienionych
     * wierszach (ta sama pułapka co B13).
     *
     * @throws \InvalidArgumentException pusta nazwa
     */
    public function update(int $id, string $name, ?string $jobTitle, ?string $phone, ?string $email, ?string $comment, ?bool $isActive = null): bool {
        $MsaDB = $this->MsaDB;
        $name = trim($name);
        if ($name === '') {
            throw new \InvalidArgumentException("Nazwa osoby kontaktowej jest wymagana.");
        }
        // Rekord musi istnieć — inaczej zapis zgłaszałby sukces.
        if ($this->getById($id) === null) {
            return false;
        }
        $fields = [
            'name' => $name,
            'job_title' => $jobTitle,
            'phone' => $phone,
            'email' => $email,
            'comment' => $comment,
        ];
        if ($isActive !== null) {
            $fields['isActive'] = $isActive ? 1 : 0;
        }
        return $MsaDB->update(
            'list__vendor_supplier',
            $fields,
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
