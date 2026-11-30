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
    * Returns how many conditional format rules a tab currently has.
    * Needed to replace (not stack) rules on every run, since writeToSheet()
    * clears values only and leaves formatting rules in place.
    * @param string $spreadsheetId
    * @param int $sheetId
    * @return int|bool Rule count, or false on failure.
    */
    function getConditionalFormatCount($spreadsheetId = '', $sheetId = 0) {
        try {
            foreach ($this -> service -> spreadsheets -> get($spreadsheetId) -> getSheets() as $sheet) {
                if ($sheet -> getProperties() -> getSheetId() === $sheetId) {
                    return count((array) $sheet -> getConditionalFormats());
                }
            }
            return 0;
        } catch(\Exception $e) {
            if( 401 == $e -> getCode() ) {
                $OAuth = new GoogleOAuth();
                $OAuth -> regenerateToken();
                $arr_token = (array) $OAuth -> get_access_token();
                $client = $this -> getClient($arr_token);
                $this -> service = new \Google_Service_Sheets($client);
                return $this -> getConditionalFormatCount($spreadsheetId, $sheetId);
            } else {
                print_r($e -> getMessage());
                return false;
            }
        }
    }

    /**
    * Sends raw spreadsheets.batchUpdate requests (formatting, filters, rules...).
    * @param string $spreadsheetId
    * @param array $requests list of request arrays, e.g. [['repeatCell' => [...]], ...]
    * @return bool
    */
    function batchUpdate($spreadsheetId = '', $requests = []) {
        if (empty($requests)) return true;
        try {
            $batch = new \Google_Service_Sheets_BatchUpdateSpreadsheetRequest(['requests' => $requests]);
            $this -> service -> spreadsheets -> batchUpdate($spreadsheetId, $batch);
            return true;
        } catch(\Exception $e) {
            if( 401 == $e -> getCode() ) {
                $OAuth = new GoogleOAuth();
                $OAuth -> regenerateToken();
                $arr_token = (array) $OAuth -> get_access_token();
                $client = $this -> getClient($arr_token);
                $this -> service = new \Google_Service_Sheets($client);
                return $this -> batchUpdate($spreadsheetId, $requests);
            } else {
                print_r($e -> getMessage());
                return false;
            }
        }
    }
}
