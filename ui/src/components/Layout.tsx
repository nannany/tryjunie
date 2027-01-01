import { Outlet } from "react-router-dom";
import Navbar from "./Navbar";

const Layout = () => {
  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <div className="flex">
        <main className="min-w-0 flex-1 p-3 lg:p-6 max-lg:bg-slate-50 max-lg:min-h-[calc(100dvh-60px)]">
          <Outlet />
        </main>
      </div>
    </div>
  );
};

export default Layout;
