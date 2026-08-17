import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

function App() {
  return (
    <main className="shell">
      <p className="eyebrow">LOL AUCTION · V1</p>
      <h1>比赛选人客户端</h1>
      <p className="intro">
        服务端权威的多人顺序竞价系统。房间大厅、管理员控制台和队长竞拍界面将在
        下一阶段接入。
      </p>
      <section className="status-card">
        <span className="status-dot" />
        <div>
          <strong>项目基础架构已就绪</strong>
          <p>核心规则状态机正在由自动化测试保护。</p>
        </div>
      </section>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
