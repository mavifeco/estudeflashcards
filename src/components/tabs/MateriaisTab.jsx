import { memo } from "react";
import EditalManager from "../edital/EditalManager.jsx";

const MateriaisTab = memo(({ C, isMobile }) => {
  return <EditalManager C={C} isMobile={isMobile} />;
});

export default MateriaisTab;
