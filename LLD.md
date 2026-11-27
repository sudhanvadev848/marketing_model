# Low-level design

## Data

| Structure | Fields | Purpose |
| --- | --- | --- |
| Session | `session_id`, ordered `pages`, optional `country_group` | Holds one source sequence or a group of retail clicks. IDs are local to each source. |
| Path count | Ordered `pages`, number of supporting `sessions`, `support` | Describes an adjacent pair or triple and the share of all sessions containing it. |
| Profile | `profile_id`, label, defining `path_support`, assigned `sessions`, `profile_share` | Describes one assignment group. Fallback groups have a blank path support. |

MSNBC supplies its category names in the compressed file header. The retail loader groups by session ID and sorts by click order. It maps the main category to trousers, skirts, blouses, or sale. Country code 29 represents Poland. Other geographic codes from 1 to 42 represent the comparison group, excluding code 12 for unidentified. Domain-only codes and sessions with conflicting codes also have an unknown country group. Online Shoppers is summarized at the level of its own region codes.

## Path mining and assignment

1. For each session, collect the distinct contiguous two- and three-click windows in a set. Add each window once to the overall count. Divide by all sessions, including single clicks.
2. Keep paths with support at or above `MINIMUM_SUPPORT` (default `0.005`). Rank by descending count, then descending length, then alphabetical order of the category names. Use the first `MAX_PROFILES` (default `10`) as candidate profiles.
3. Assign each session to its longest matching candidate. Among equal lengths, use the higher-ranked path. Assign single clicks and unmatched multi-clicks to their own groups. Divide profile size by all sessions for the profile share.

The full MSNBC run streams the gzip file twice. The miner retains path counts, and the profile pass retains profile counts. The retail source is small enough to hold the reconstructed sessions in a list.

## Geography and outputs

Each retail profile has a 2 × 2 table with membership in the profile versus all remaining sessions and Poland versus other known countries. Use one observation per session. Keep unknown-country sessions in the path and profile totals, and count them separately in the geography output. Flag a test when any table margin is empty or any expected cell count is below five.

Apply Bonferroni and Benjamini–Yekutieli FDR to the family of valid Pearson chi-square p-values. The FDR method accommodates the dependence from comparing profiles against overlapping sets of sessions. Mark results significant at or below `ALPHA` (default `0.05`). The rate difference is the profile's percentage among Poland sessions minus its percentage among other known-country sessions. Interpret results as associations within the retail clickstream and treat country as the IP-derived geographic group.

| Output | Contents |
| --- | --- |
| `msnbc_paths.csv`, `retail_paths.csv` | Path labels, supporting session counts, support fractions |
| `msnbc_profiles.csv`, `retail_profiles.csv` | Profile labels, defining path support, assigned session counts and shares |
| `retail_geography_tests.csv` | Group counts and rates, percentage-point differences, raw and adjusted p-values, decisions and test status |
| `online_shoppers_by_region.csv` | Session and visitor-type counts, plus median page counts by region |

## Verification

The unit tests cover adjacency and order, repeated occurrences, the inclusive cutoff, empty input, profile selection priority, fallback assignments, format decoding, geography codes, sparse tables, and hand-calculated p-value corrections. The notebook checks official source totals and reconciles the number of sessions across profiles and geography groups.
