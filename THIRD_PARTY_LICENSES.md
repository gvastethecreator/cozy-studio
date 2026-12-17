# Third-Party Licenses

Cozy Studio is distributed under the MIT License (see `LICENSE` at the repo root and the `license` field in `package.json`).
A few bundled components are derived from upstream projects under different terms. This file lists them, the path where they live in this repository, and where to find the full license text and upstream attribution.

| Component                                     | Path in this repo                                                             | Upstream                                                                                                                                                    | License | Notes                                                                                                                                                                                                                                                                       |
| --------------------------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AmbientCSS lighting (selected)                | `styles/workbench-ambient.css`, `third-party/ambientcss/LICENSE`              | [kikkupico/ambientcss](https://github.com/kikkupico/ambientcss) (`packages/ambient-css`)                                                                    | MIT     | Selected, adapted lighting equations from Ambient 0.2.0 / ambient-css 3.1.0. Copyright (c) 2026 Ramakrishnan Veeraragavan. Full MIT text at `third-party/ambientcss/LICENSE`. Not an unmodified or full upstream package.                                                   |
| Manrope variable font                         | `third-party/manrope/` (woff2 subsets and `LICENSE`), `styles/manrope.css`    | [sharanda/manrope](https://github.com/sharanda/manrope), files from [Fontsource](https://fontsource.org/fonts/manrope) `@fontsource-variable/manrope` 5.3.0 | OFL-1.1 | Unmodified woff2 subsets, self-hosted so the UI does not load Google Fonts. Copyright 2019 The Manrope Project Authors. Full OFL text at `third-party/manrope/LICENSE`.                                                                                                     |
| Surco UI, Brio Display and Pulso Mono fonts   | `third-party/customui-fonts/` (woff2 files and `OFL.txt`), `styles/fonts.css` | customUI `src/fonts`                                                                                                                                        | OFL-1.1 | Copyright 2026 gvastethecreator. The files carry the copyright, license and license address, and are installable (embedding flag 0). Full OFL text at `third-party/customui-fonts/OFL.txt`; the portable build copies it to `third-party/page-licenses/customui-fonts.txt`. |
| customUI tokens and theme map                 | `styles/customui-tokens.css`, `styles/customui-theme.css`                     | [customUI](https://ui.gvaste.dev/)                                                                                                                          | MIT     | Copyright (c) 2026 customUI contributors. Full license: `third-party/customui/LICENSE`.                                                                                                                                                                                     |
| Inter Tight and JetBrains Mono variable fonts | `@fontsource-variable/inter-tight`, `@fontsource-variable/jetbrains-mono`     | Fontsource 5.3.0                                                                                                                                            | OFL-1.1 | Licenses are included in the installed packages.                                                                                                                                                                                                                            |

If you add a new bundled component that is not under MIT, update this table in the same commit and keep the full upstream license text next to the component.

## Packages inside the built page

The portable ZIP does not install the packages that only the built page uses. Their licences travel in these places:

- `dist/third-party-licenses.md`: the packages in the page's scripts. The page build writes it.
- `third-party/page-licenses/`: the fonts and Tailwind CSS. The portable build copies them.
- ONNX Runtime Web 1.23.2 (`onnxruntime-web` and `onnxruntime-common`), used by the depth model in the page: MIT, with the [ONNX Runtime](#onnx-runtime) text below.

## Optional Library semantic search

These files are downloaded directly from the upstream publishers only when a user activates local semantic search. The portable app does not contain them.

- [SigLIP 2 Base Patch16 224](https://huggingface.co/google/siglip2-base-patch16-224), Google, [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0). Studio uses the [ONNX Community INT8 export and configuration](https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX/tree/dedd1e35000301332db9d8d769b3c0f9d5af72ad).
- [Hugging Face tokenizers 0.2.0](https://www.npmjs.com/package/@huggingface/tokenizers/v/0.2.0), Apache License 2.0. The download retains the license in `node_modules/@huggingface/tokenizers/LICENSE` under the installed runtime.
- [ONNX Runtime 1.31.1](https://github.com/microsoft/onnxruntime/tree/v1.31.1), `onnxruntime-node` and `onnxruntime-common`, MIT. See the upstream [third-party notices](https://github.com/microsoft/onnxruntime/blob/v1.31.1/ThirdPartyNotices.txt) for included components. Studio extracts the CPU runtime for the current platform, including the Windows package's DirectML and DXCompiler libraries on Windows.

### ONNX Runtime

MIT License

Copyright (c) Microsoft Corporation

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
