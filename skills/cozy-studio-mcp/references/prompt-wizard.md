# Prompt Wizard

Prompt Wizard keeps its analysis projects in its own local library, not in a Studio workspace. The `wizard_` tools read and write that library: the same one the Prompt Wizard tab uses, through the same checks. They call no analysis client and no image provider.

## Tools and access

| Tool                     | Access    | What it does                                                                                           |
| ------------------------ | --------- | ------------------------------------------------------------------------------------------------------ |
| `wizard_status`          | Read only | Returns `libraryId`, the revision, the location and the project counts.                                |
| `wizard_projects`        | Read only | `action: "list"` lists projects and sessions without image bytes; `"get"` with `id` reads one project. |
| `wizard_compose_request` | Read only | Builds the visual analysis request for a session and a named `providerId`.                             |
| `wizard_create_project`  | Organize  | Creates an empty project.                                                                              |
| `wizard_create_session`  | Organize  | Creates a session in a project.                                                                        |
| `wizard_attach_image`    | Organize  | Attaches a Library image to a session by its catalog image ID. The session keeps only the ID.          |
| `wizard_save_report`     | Organize  | Saves the full JSON report of a composed request into its session.                                     |

Generation is not here: use `studio_generate`.

Prompt Wizard is an optional module and starts off. While it is off, `tools/list` leaves the `wizard_` tools out and a call answers 404 `workflow_module_disabled`. Tell the user to turn it on in Settings > Extensions > Workflow modules; do not change it yourself.

## Steps

1. Call `wizard_status` and pass its `libraryId` to every other `wizard_` tool.
2. Create or pick a project and a session, then attach the image by its catalog image ID: one from `studio_catalog`, or, for a new image, the ID `studio_import_reference` returns (Full control).
3. Call `wizard_compose_request` with the client the user chose and `language` set to the Studio UI language (`en` or `es`, from `studio_settings`). Never guess `providerId`.
4. Run the returned request with that client yourself, then call `wizard_save_report` with the request exactly as composed and the full report (never a patch).

A save fails with a conflict when the project changed after the request was composed: compose a new request.
