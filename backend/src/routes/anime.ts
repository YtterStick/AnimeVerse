import { Router, Request, Response, NextFunction } from "express";
import { jikanService, GENRE_MAP } from "../services/jikanService";

const router = Router();

// Cache public anime metadata in browsers (5 min) and CDN edges (10 min) to minimize Render bandwidth
router.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader("Cache-Control", "public, max-age=300, s-maxage=600, stale-while-revalidate=900");
  next();
});

// GET /api/anime/genres
router.get("/genres", (_req: Request, res: Response) => {
  const genres = Object.entries(GENRE_MAP).map(([name, id]) => ({ id, name }));
  res.json({ data: genres });
});

// GET /api/anime/search
router.get("/search", async (req: Request, res: Response, _next: NextFunction) => {
  try {
    const q = (req.query.q as string) || "";
    const page = parseInt(req.query.page as string, 10) || 1;
    const genres = (req.query.genres as string) || "";
    const orderBy = (req.query.order_by as string) || "";
    const status = (req.query.status as string) || "";
    const type = (req.query.type as string) || "";
    const adult = (req.query.adult as string) || "";
    const data = await jikanService.searchAnime(q, page, genres, orderBy, status, type, adult);
    res.json(data);
  } catch (error: any) {
    console.warn("[AnimeRoute] Search failed:", error.message);
    res.json({
      data: [],
      pagination: {
        last_visible_page: 1,
        has_next_page: false,
        current_page: 1,
        items: { count: 0, total: 0, per_page: 25 },
      },
    });
  }
});

// GET /api/anime/top-rated
router.get("/top-rated", async (req: Request, res: Response) => {
  try {
    const page = parseInt(req.query.page as string, 10) || 1;
    const data = await jikanService.getTopRated(page);
    res.json(data);
  } catch (error: any) {
    console.warn("[AnimeRoute] Top-rated failed:", error.message);
    res.json({
      data: [],
      pagination: { last_visible_page: 1, has_next_page: false, current_page: 1 },
    });
  }
});

// GET /api/anime/trending
router.get("/trending", async (req: Request, res: Response) => {
  try {
    const page = parseInt(req.query.page as string, 10) || 1;
    const data = await jikanService.getTrending(page);
    res.json(data);
  } catch (error: any) {
    console.warn("[AnimeRoute] Trending failed:", error.message);
    res.json({
      data: [],
      pagination: { last_visible_page: 1, has_next_page: false, current_page: 1 },
    });
  }
});

// GET /api/anime/top-airing
router.get("/top-airing", async (req: Request, res: Response) => {
  try {
    const page = parseInt(req.query.page as string, 10) || 1;
    const data = await jikanService.getTopAiring(page);
    res.json(data);
  } catch (error: any) {
    console.warn("[AnimeRoute] Top-airing failed:", error.message);
    res.json({
      data: [],
      pagination: { last_visible_page: 1, has_next_page: false, current_page: 1 },
    });
  }
});

// GET /api/anime/upcoming
router.get("/upcoming", async (req: Request, res: Response) => {
  try {
    const page = parseInt(req.query.page as string, 10) || 1;
    const data = await jikanService.getUpcoming(page);
    res.json(data);
  } catch (error: any) {
    console.warn("[AnimeRoute] Upcoming failed:", error.message);
    res.json({
      data: [],
      pagination: { last_visible_page: 1, has_next_page: false, current_page: 1 },
    });
  }
});

// GET /api/anime/netflix
router.get("/netflix", async (req: Request, res: Response) => {
  try {
    const page = parseInt(req.query.page as string, 10) || 1;
    const data = await jikanService.getNetflixSeries(page);
    res.json(data);
  } catch (error: any) {
    console.warn("[AnimeRoute] Netflix series failed:", error.message);
    res.json({
      data: [],
      pagination: { last_visible_page: 1, has_next_page: false, current_page: 1 },
    });
  }
});

// GET /api/anime/newly-released
router.get("/newly-released", async (req: Request, res: Response) => {
  try {
    const page = parseInt(req.query.page as string, 10) || 1;
    const data = await jikanService.getNewlyReleased(page);
    res.json(data);
  } catch (error: any) {
    console.warn("[AnimeRoute] Newly-released failed:", error.message);
    res.json({
      data: [],
      pagination: { last_visible_page: 1, has_next_page: false, current_page: 1 },
    });
  }
});

// GET /api/anime/movies
router.get("/movies", async (req: Request, res: Response) => {
  try {
    const page = parseInt(req.query.page as string, 10) || 1;
    const data = await jikanService.getMovies(page);
    res.json(data);
  } catch (error: any) {
    console.warn("[AnimeRoute] Movies failed:", error.message);
    res.json({
      data: [],
      pagination: { last_visible_page: 1, has_next_page: false, current_page: 1 },
    });
  }
});

// GET /api/anime/popular
router.get("/popular", async (req: Request, res: Response) => {
  try {
    const page = parseInt(req.query.page as string, 10) || 1;
    const data = await jikanService.getPopular(page);
    res.json(data);
  } catch (error: any) {
    console.warn("[AnimeRoute] Popular failed:", error.message);
    res.json({
      data: [],
      pagination: { last_visible_page: 1, has_next_page: false, current_page: 1 },
    });
  }
});

// GET /api/anime/schedule?day=monday
router.get("/schedule", async (req: Request, res: Response) => {
  try {
    const day = (req.query.day as string) || "monday";
    const data = await jikanService.getSchedule(day);
    res.json(data);
  } catch (error: any) {
    console.warn("[AnimeRoute] Schedule failed:", error.message);
    res.json({
      data: [],
      pagination: { last_visible_page: 1, has_next_page: false, current_page: 1 },
    });
  }
});

// GET /api/anime/:id
router.get("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      return res.status(400).json({ message: "Invalid Anime ID" });
    }
    const data = await jikanService.getAnimeDetails(id);
    res.json(data);
  } catch (error: any) {
    console.warn(`[AnimeRoute] Details for ${req.params.id} failed:`, error.message);
    res.setHeader("Retry-After", "3");
    res.status(503).json({
      message: "Anime data source is temporarily busy. Please try again in a few seconds.",
    });
  }
});

// GET /api/anime/:id/episodes
router.get("/:id/episodes", async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const pageParam = req.query.page;
    const page = pageParam === "all" ? "all" : parseInt(pageParam as string, 10) || 1;
    if (isNaN(id)) {
      return res.status(400).json({ message: "Invalid Anime ID" });
    }
    const data = await jikanService.getAnimeEpisodes(id, page);
    res.json(data);
  } catch (error: any) {
    console.warn(`[AnimeRoute] Episodes for ${req.params.id} failed:`, error.message);
    res.json({
      data: [],
      pagination: { last_visible_page: 1, has_next_page: false, current_page: 1 },
    });
  }
});

// GET /api/anime/:id/seasons
router.get("/:id/seasons", async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      return res.status(400).json({ message: "Invalid Anime ID" });
    }
    const data = await jikanService.getAnimeSeasons(id);
    res.json(data);
  } catch (error: any) {
    console.warn(`[AnimeRoute] Seasons for ${req.params.id} failed:`, error.message);
    res.json({ data: [] });
  }
});

// GET /api/anime/:id/recommendations
router.get("/:id/recommendations", async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      return res.status(400).json({ message: "Invalid Anime ID" });
    }
    const data = await jikanService.getAnimeRecommendations(id);
    res.json(data);
  } catch (error: any) {
    console.warn(`[AnimeRoute] Recommendations for ${req.params.id} failed:`, error.message);
    res.json({ data: [] });
  }
});

export default router;
