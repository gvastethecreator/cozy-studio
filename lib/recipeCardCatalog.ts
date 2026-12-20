import src from '../assets/recipes/cards/recipe-styles.webp';
import small from '../assets/recipes/cards/responsive/256/recipe-styles.webp';
import medium from '../assets/recipes/cards/responsive/512/recipe-styles.webp';
import large from '../assets/recipes/cards/responsive/768/recipe-styles.webp';

export const stylesCard = {
  src,
  srcSet: `${small} 256w, ${medium} 512w, ${large} 768w, ${src} 1024w`,
};
