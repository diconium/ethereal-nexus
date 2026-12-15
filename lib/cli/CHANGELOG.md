# @ethereal-nexus/cli

## 2.0.0

### Major Changes

- 64b9271: Require Node.js 26 or newer. Update archive creation and file matching to use patched dependencies while preserving compatibility with the dashboard's publish endpoint.

## 1.4.0

### Minor Changes

- a9beea6: Enhance SpectrumMediaField component with file type handling and improved UI for asset selection

## 1.3.0

### Minor Changes

- 4037852: fix: separate negation patterns from regular patterns in tar exclusion logic

## 1.2.6

### Patch Changes

- 5c9c9a3: Update tar version due to detected vulnerability

## 1.2.5

### Patch Changes

- ad57b45: Improve dialogs

## 1.2.4

### Patch Changes

- e49033f: Improve dialogs

## 1.2.3

### Patch Changes

- 835d73e: chore: update next, react, and react-dom versions in package.json

## 1.2.0

### Minor Changes

- 61a6731: enhance cookie handling for secure API key retrieval based on protocol

## 1.1.0

### Minor Changes

- 372fe63: Keycloak integration with CLI

## 1.0.2

### Patch Changes

- f04e803: fix: added correct filter function for tar library
- bbdbfb2: feat: Adds component generation, and publishing, via ai

## 1.0.1

### Patch Changes

- 1bea8ca: fix: added correct filter function for tar library

## 1.0.0

### Major Changes

- 1bf798d: This is the first Major release of Ethereal Nexus!

  Added environments features. This allows projects to have several configurations based on the respective environemnt and to publish them from one environment to the other using launches.
  Because of this there were breaking changes to the schema of the component configs.
