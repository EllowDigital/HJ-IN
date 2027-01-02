import { usePublication } from "@/data/publication";
import type { Article } from "@/data/news";
import { sectionPicks } from "@/data/recommendations";
import { NewsCard } from "./NewsCard";
import { StoryPicks } from "./StoryPicks";

export function SectionFeed({ stories, english }: { stories: Article[]; english: boolean }) {
  const { articles } = usePublication(english);
  const picks = sectionPicks(stories, english ? "en" : "hi", articles);
  const lead = stories[0];
  if (!lead) return null;
  const next = stories.slice(1, 3);
  const rest = stories.slice(3);
  return (
    <div className="section-feed" data-pair={next.length} data-picks={!!picks.stories.length}>
      <NewsCard article={lead} showExcerpt priority className="feed-lead" />
      {!!next.length && (
        <div className="feed-next">
          {next.map((story) => (
            <NewsCard
              key={story.id}
              article={story}
              variant="compact"
              showExcerpt={next.length === 1}
            />
          ))}
        </div>
      )}
      {rest.length > 0 && (
        <div className="story-deck feed-rest" data-count={rest.length}>
          {rest.map((story) => (
            <NewsCard key={story.id} article={story} variant="compact" showExcerpt />
          ))}
        </div>
      )}
      <StoryPicks kind={picks.kind} stories={picks.stories} />
    </div>
  );
}
