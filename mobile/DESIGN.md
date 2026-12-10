# Dashboard design

One Android-first monitoring screen, built for a lab bench. Demo and Live stay
visible at the top so simulated values aren't mistaken for hardware readings.
Panel output comes first, then servo targets, then the four light sensors.

| Role | Token |
| --- | --- |
| Background | `#0B1717` |
| Instrument surface | `#142626` |
| Outline and chart grid | `#334A48` |
| Text and secondary text | `#EDF5EB`, `#A7BBB3` |
| Voltage / live signal | `#E8F59D` |
| Mode selection, angle needles, and light bars | `#9EE1D6` |
| Connection warning | `#FFCB90` |

Use tabular numerals for measurements. Keep the voltage history on the same
surface as the latest reading; the servo dials show commanded angles only.
Missing values use a dash. Connection state always has a text label.
