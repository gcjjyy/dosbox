import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DosFrame } from "./DosFrame";

describe("DosFrame", () => {
  it("keeps the audio prompt outside the DOS screen", () => {
    const html = renderToStaticMarkup(
      <DosFrame
        loadSave={async () => null}
        driveUrl="/api/dos/fs"
        configUrl="/dosbox.conf"
        onReady={() => undefined}
      />,
    );

    expect(html).toContain("<canvas");
    expect(html).not.toContain("data-dos-audio-unlock");
  });
});
