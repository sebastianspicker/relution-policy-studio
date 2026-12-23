/** Takes a local file and starts its import; leaving the page forgets the file together with its name. */
import { useEffect, useState, type JSX } from "react";

export function FileImportControl(props: {
  readonly label: string;
  readonly ariaLabel: string;
  readonly accept: string;
  readonly onFileChange: (file: File | undefined) => void;
  readonly onImport: () => void;
}): JSX.Element {
  const [fileName, setFileName] = useState<string>();
  useEffect(() => () => props.onFileChange(undefined), []);
  return (
    <div className="template-import">
      <label className="btn file-input-label" title={fileName ?? `Select ${props.ariaLabel}`}>
        {fileName ?? "Choose file…"}
        <input
          type="file"
          accept={props.accept}
          aria-label={props.ariaLabel}
          className="visually-hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            props.onFileChange(file);
            setFileName(file?.name);
          }}
        />
      </label>
      <button type="button" onClick={props.onImport}>
        {props.label}
      </button>
    </div>
  );
}
