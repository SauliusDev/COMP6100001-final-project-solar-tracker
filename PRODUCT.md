# Product

<!-- impeccable:product-schema 1 -->

## Platform

android

## Stack

Expo, React Native, and TypeScript.

## Product purpose

A read-only phone dashboard for the course solar tracker. The student can demonstrate incoming light, solar output, and the two servo targets with or without hardware.

## Capabilities and constraints

Demo readings are simulated. Live readings come from the ESP32 over local Wi-Fi. The current bridge sends voltage but not power or current; missing measurements must not be displayed as zero. Servo angles are commanded targets, not measured positions.
