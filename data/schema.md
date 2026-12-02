# Trip record schema

Every import path — pasted text, HTML, JSON, bookmarklet — normalizes to this shape before
anything is computed.

```json
{
  "date": "2026-03-14",
  "time": "23:41",
  "stop": "15th St Station",
  "fare": 2.5,
  "mode": "Subway",
  "fareType": "Travel Wallet",
  "route": "MFL",
  "exitStop": "",
  "exitDate": null,
  "exitTime": null
}
```

| Field | Type | Notes |
|---|---|---|
| `date` | `YYYY-MM-DD` | Local date of the tap. Required; rows without it are dropped. |
| `time` | `HH:MM` or `null` | Local 24-hour time. `null` when the page shows a date only. Time-based stats ignore nulls rather than pretending midnight. |
| `stop` | string | Boarding stop as printed on the site. Empty when the copy lost it. |
| `fare` | number or `null` | USD. `null` when the row has no fare (pass-covered rides). |
| `mode` | enum | `Bus`, `Subway`, `Trolley`, `Regional Rail`, `NHSL`, `Other`. |
| `fareType` | string | Raw “Type” column (`Travel Wallet`, `Transfer`, `Key Card`, …). Transfers are detected by `/transfer/i`. |
| `route` | string | Route or vehicle identifier (`42`, `Market-Frankford Line`, `Broad Street Line`, `Paoli/Thorndale`). SEPTA Key’s `L1/-`, `B1/-`, `T2/9045` codes are split from the vehicle suffix and mapped to 2025 SEPTA Metro names. |
| `exitStop` | string | Regional Rail tap-out stop when present. Otherwise empty. |
| `exitDate` / `exitTime` | string or `null` | Tap-out date/time when present. |

## Accepted date formats

```
MM/DD/YYYY hh:mm AM     03/14/2026 8:05 AM
M/D/YY                   3/14/26
ISO                      2026-03-14T23:41:00
Month name               Nov 22, 2026 12:47 PM
Relative                 Today 6:55 AM / Yesterday 6:12 PM
```

`Today` and `Yesterday` resolve against the import time; import the copy the same day for exact
dates. Rows without a parseable date are dropped.

## Accepted JSON keys

`normalizeTrip()` accepts several spellings so the app can outlive a schema change:

- date: `date`, `entryDate`, `entry_date`, `transactionDate`, `transaction_date`, `timestamp`, `ts`, `datetime`, `dateTime`
- stop: `stop`, `entryStop`, `entry_stop`, `location`, `station`
- fare: `fare`, `amount`, `price`, `fareAmount`, `fare_amount`
- mode: `mode`, `service`, `transportation`, `modeName`
- type: `fareType`, `fare_type`, `type`, `product`, `passType`
- route: `route`, `routeVehicle`, `route_vehicle`, `routeName`, `route_name`, `line`
- exit: `exitStop`, `exit_stop`, `destination`, `exitDate`, `exit_date`, `exitTimestamp`, `exit_timestamp`

## What a text copy looks like

The trip grid is a set of nested divs, so a plain copy often arrives one field per line:

```
Entry Date
03/14/2026 11:41 PM
Entry Stop
15th St Station
Fare
$2.50
Mode
Subway
Type
Travel Wallet
Route/Vehicle #
MFL
```

Tab-separated rows with a header work too:

```
Entry Date	Entry Stop	Fare	Mode	Type	Route/Vehicle #
03/14/2026 8:05 AM	15th St Station	$2.50	Bus	Travel Wallet	42
```

Both are parsed by `js/parse.js`. Rows missing a date are skipped; exact duplicates
(same date, time, stop, route, mode, fare) are collapsed so expanded/collapsed copies don’t
double-count.

## Derived, never stored

Everything else — top routes, night share, streaks, persona — is computed at render time in
`js/stats.js`. The app stores only the normalized trip array in `localStorage`.
