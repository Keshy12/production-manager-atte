<?php
namespace Atte\Api;

class GoogleSheets
{
    private $service;

    public function __construct(){
        $OAuth = new GoogleOAuth();
        $arr_token = (array) $OAuth->get_access_token();
        $client = $this -> getClient($arr_token);
        $this -> service = new \Google_Service_Sheets($client);      
    }

    private function getClient($arr_token){
        $client = new \Google_Client();
        $accessToken = array(
            'access_token' => $arr_token['access_token'],
            'expires_in' => $arr_token['expires_in'],
        );
        $client->setAccessToken($accessToken);
        return $client;
    }

    /**
    * Read values from sheet.
    * @param string $spreadsheetId
    * @param string $sheetName
    * @param string $range syntax X:Y
    * @return array|bool Values read, or false on failure.
    */
    function readSheet($spreadsheetId = '',$sheetName = '', $range = '') {
        try {
            $response = $this -> service->spreadsheets_values->get($spreadsheetId, $sheetName.'!'.$range);
            $values = $response->getValues();
            return $values;
        } catch(\Exception $e) {
            if( 401 == $e->getCode() ) {
                $OAuth = new GoogleOAuth();
                $OAuth -> regenerateToken();
                $arr_token = (array) $OAuth->get_access_token();
                $client = $this -> getClient($arr_token);
                $this -> service = new \Google_Service_Sheets($client);
                return $this -> readSheet($spreadsheetId,$sheetName,$range);
            } else {
                print_r($e->getMessage());
                return false;
            }
        }
    }

    /**
    * Append to sheet, write after last cell with values. No override.
    * @param string $spreadsheetId
    * @param string $sheetName
    * @param string $range syntax X:Y
    * @param array $values to insert
    * @return int|bool Number of updated cells, or false on failure.
    */
    function appendToSheet($spreadsheetId = '',$sheetName = '', $range = '', $values = []) {
        try {
            $body = new \Google_Service_Sheets_ValueRange([
                'values' => $values
            ]);
            $params = [
                'valueInputOption' => 'USER_ENTERED'
            ];
            $result = $this->service->spreadsheets_values->append($spreadsheetId, $sheetName."!".$range, $body, $params);
            return get_object_vars($result)["updates"]["updatedCells"];
        } catch(\Exception $e) {
            if( 401 == $e->getCode() ) {
                $OAuth = new GoogleOAuth();
                $OAuth -> regenerateToken();
                $arr_token = (array) $OAuth->get_access_token();
                $client = $this -> getClient($arr_token);
                $this -> service = new \Google_Service_Sheets($client);
                return $this -> appendToSheet($spreadsheetId, $sheetName, $range, $values);
            } else {
                print_r($e->getMessage());
                return false;
            }
        }
    }

    /**
    * Write to sheet, clearing cells before inserting. Override.
    * @param string $spreadsheetId
    * @param string $sheetName
    * @param string $range syntax X:Y
    * @param array $values to insert
    * @param string $valueInputOption 'USER_ENTERED' (default) or 'RAW'.
    *        Use 'RAW' to keep literal "\n" as in-cell line breaks instead of
    *        letting Sheets interpret the value as user input.
    * @return int|bool Number of written cells, or false on failure.
    */
    function writeToSheet($spreadsheetId = '',$sheetName = '', $range = '', $values = [], $valueInputOption = 'USER_ENTERED') {
        try {
            $bodyClear = new \Google_Service_Sheets_ClearValuesRequest();
            $body = new \Google_Service_Sheets_ValueRange([
                'values' => $values
            ]);
            $params = [
                'valueInputOption' => $valueInputOption
            ];
            $range = empty($range) ? $range : "!".$range;
            $result = $this->service->spreadsheets_values->clear($spreadsheetId, $sheetName.$range, $bodyClear);
            $result = $this->service->spreadsheets_values->update($spreadsheetId, $sheetName.$range, $body, $params);
            return $result -> getUpdatedCells();
        } catch(\Exception $e) {
            if( 401 == $e->getCode() ) {
                $OAuth = new GoogleOAuth();
                $OAuth -> regenerateToken();
                $arr_token = (array) $OAuth->get_access_token();
                $client = $this -> getClient($arr_token);
                $this -> service = new \Google_Service_Sheets($client);
                return $this -> writeToSheet($spreadsheetId, $sheetName, $range, $values, $valueInputOption);
            } else {
                print_r($e->getMessage());
                return false;
            }
        }
    }

    /**
    * Returns the sheetId of a tab, creating the tab when it does not exist yet.
    * @param string $spreadsheetId
    * @param string $sheetName
    * @return int|bool sheetId on success, false on failure.
    */
    function ensureSheet($spreadsheetId = '', $sheetName = '') {
        try {
            foreach ($this -> service -> spreadsheets -> get($spreadsheetId) -> getSheets() as $sheet) {
                if ($sheet -> getProperties() -> getTitle() === $sheetName) {
                    return $sheet -> getProperties() -> getSheetId();
                }
            }

            $properties = new \Google_Service_Sheets_SheetProperties();
            $properties -> setTitle($sheetName);
            $addSheet = new \Google_Service_Sheets_AddSheetRequest();
            $addSheet -> setProperties($properties);
            $request = new \Google_Service_Sheets_Request(['addSheet' => $addSheet]);
            $batch = new \Google_Service_Sheets_BatchUpdateSpreadsheetRequest();
            $batch -> setRequests([$request]);
            $result = $this -> service -> spreadsheets -> batchUpdate($spreadsheetId, $batch);

            return $result -> getReplies()[0] -> getAddSheet() -> getProperties() -> getSheetId();
        } catch(\Exception $e) {
            if( 401 == $e -> getCode() ) {
                $OAuth = new GoogleOAuth();
                $OAuth -> regenerateToken();
                $arr_token = (array) $OAuth -> get_access_token();
                $client = $this -> getClient($arr_token);
                $this -> service = new \Google_Service_Sheets($client);
                return $this -> ensureSheet($spreadsheetId, $sheetName);
            } else {
                print_r($e -> getMessage());
                return false;
            }
        }
    }

    /**
    * Formats a tab: column widths, bold + frozen header row, optional filter row.
    * @param string $spreadsheetId
    * @param string $sheetName
    * @param int $sheetId
    * @param array $columnWidths [columnIndex => pixelSize]
    * @param bool $freezeHeader freeze the first row
    * @param bool $autoFilter add a filter row under the header
    * @return bool
    */
    function formatSheet($spreadsheetId = '', $sheetName = '', $sheetId = 0, $columnWidths = [], $freezeHeader = true, $autoFilter = false) {
        try {
            $requests = [];

            foreach ($columnWidths as $columnIndex => $pixelSize) {
                $requests[] = new \Google_Service_Sheets_Request([
                    'updateDimensionProperties' => new \Google_Service_Sheets_UpdateDimensionPropertiesRequest([
                        'range' => [
                            'sheetId' => $sheetId,
                            'dimension' => 'COLUMNS',
                            'startIndex' => $columnIndex,
                            'endIndex' => $columnIndex + 1,
                        ],
                        'properties' => ['pixelSize' => $pixelSize],
                        'fields' => 'pixelSize'
                    ])
                ]);
            }

            if ($freezeHeader) {
                $requests[] = new \Google_Service_Sheets_Request([
                    'updateSheetProperties' => new \Google_Service_Sheets_UpdateSheetPropertiesRequest([
                        'properties' => [
                            'sheetId' => $sheetId,
                            'gridProperties' => ['frozenRowCount' => 1],
                        ],
                        'fields' => 'gridProperties.frozenRowCount'
                    ])
                ]);
            }

            $requests[] = new \Google_Service_Sheets_Request([
                'repeatCell' => new \Google_Service_Sheets_RepeatCellRequest([
                    'range' => [
                        'sheetId' => $sheetId,
                        'startRowIndex' => 0,
                        'endRowIndex' => 1,
                    ],
                    'cell' => [
                        'userEnteredFormat' => [
                            'textFormat' => ['bold' => true],
                            'wrapStrategy' => 'CLIP',
                        ],
                    ],
                    'fields' => 'userEnteredFormat.textFormat.bold,userEnteredFormat.wrapStrategy'
                ])
            ]);

            if ($autoFilter) {
                $requests[] = new \Google_Service_Sheets_Request([
                    'setBasicFilter' => new \Google_Service_Sheets_SetBasicFilterRequest([
                        'filter' => [
                            'range' => [
                                'sheetId' => $sheetId,
                                'startRowIndex' => 0,
                            ],
                        ]
                    ])
                ]);
            }

            $batch = new \Google_Service_Sheets_BatchUpdateSpreadsheetRequest();
            $batch -> setRequests($requests);
            $this -> service -> spreadsheets -> batchUpdate($spreadsheetId, $batch);

            return true;
        } catch(\Exception $e) {
            if( 401 == $e -> getCode() ) {
                $OAuth = new GoogleOAuth();
                $OAuth -> regenerateToken();
                $arr_token = (array) $OAuth -> get_access_token();
                $client = $this -> getClient($arr_token);
                $this -> service = new \Google_Service_Sheets($client);
                return $this -> formatSheet($spreadsheetId, $sheetName, $sheetId, $columnWidths, $freezeHeader, $autoFilter);
            } else {
                print_r($e -> getMessage());
                return false;
            }
        }
    }
}
